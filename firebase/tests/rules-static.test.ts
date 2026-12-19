/**
 * Static checks for the Firebase configuration that run without the emulator: the rules deny every
 * client read and write on every path (the API reads and writes through the Admin SDK), and the
 * index file is well formed and contains the composite indexes the API's queries need (docs/API.md).
 *
 * These checks do not replace tests/rules.test.ts, which evaluates the rules in the emulator.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const rulesSource = readFileSync(here('../firestore.rules'), 'utf8');
const firebaseJson = JSON.parse(readFileSync(here('../firebase.json'), 'utf8')) as Record<string, unknown>;
const indexesJson = JSON.parse(readFileSync(here('../firestore.indexes.json'), 'utf8')) as {
  indexes: { collectionGroup: string; queryScope: string; fields: Record<string, unknown>[] }[];
  fieldOverrides?: { collectionGroup: string; fieldPath: string; indexes: Record<string, unknown>[]; ttl?: boolean }[];
};

/** Removes // comments (outside single-quoted strings) so commented-out text cannot satisfy checks. */
function stripComments(source: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += source[i + 1] ?? '';
        i++;
      } else if (ch === "'") {
        inString = false;
      }
    } else if (ch === "'") {
      inString = true;
      out += ch;
    } else if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      out += '\n';
    } else {
      out += ch;
    }
  }
  return out;
}

interface AllowStatement {
  methods: string[];
  condition: string | null;
  text: string;
}

function allowStatements(source: string): AllowStatement[] {
  const code = stripComments(source);
  const statements: AllowStatement[] = [];
  for (const match of code.matchAll(/\ballow\s+([a-z,\s]+?)\s*(?::\s*if\b([\s\S]*?))?;/g)) {
    statements.push({
      methods: match[1].split(',').map((m) => m.trim()),
      condition: match[2] === undefined ? null : match[2].replace(/\s+/g, ' ').trim(),
      text: match[0].replace(/\s+/g, ' '),
    });
  }
  return statements;
}

const WRITE_METHODS = new Set(['write', 'create', 'update', 'delete']);
const READ_METHODS = new Set(['read', 'get', 'list']);
const KNOWN_METHODS = new Set([...READ_METHODS, ...WRITE_METHODS]);

describe('firestore.rules (static checks)', () => {
  const code = stripComments(rulesSource);
  const statements = allowStatements(rulesSource);

  it('declares rules_version 2 before anything else', () => {
    expect(code.trimStart().startsWith("rules_version = '2';")).toBe(true);
  });

  it('wraps everything in the cloud.firestore service and the default database path', () => {
    expect(code).toMatch(/service\s+cloud\.firestore\s*\{/);
    expect(code).toMatch(/match\s+\/databases\/\{database\}\/documents\s*\{/);
  });

  it('contains allow statements with known methods only', () => {
    expect(statements.length).toBeGreaterThanOrEqual(1);
    for (const s of statements) {
      for (const m of s.methods) expect(KNOWN_METHODS.has(m), `unknown method "${m}" in: ${s.text}`).toBe(true);
    }
  });

  it('never allows anything unconditionally', () => {
    for (const s of statements) {
      expect(s.condition, `unconditional allow: ${s.text}`).not.toBeNull();
      expect(s.condition, `always-true allow: ${s.text}`).not.toBe('true');
    }
  });

  it('denies every client write (write/create/update/delete are only ever "if false")', () => {
    const writeStatements = statements.filter((s) => s.methods.some((m) => WRITE_METHODS.has(m)));
    expect(writeStatements.length).toBeGreaterThanOrEqual(1);
    for (const s of writeStatements) expect(s.condition, `client write possible: ${s.text}`).toBe('false');
  });

  it('denies every client read (read/get/list are only ever "if false"), so no direct read skips the API', () => {
    const readStatements = statements.filter((s) => s.methods.some((m) => READ_METHODS.has(m)));
    expect(readStatements.length).toBeGreaterThanOrEqual(1);
    for (const s of readStatements) expect(s.condition, `client read possible: ${s.text}`).toBe('false');
  });

  it('has no rule that depends on the caller or on stored data (no request.auth, functions, get() or exists())', () => {
    // A rule that looks at the token cannot see refresh-token revocation or disabled accounts, and one
    // that looks at stored data depends on storage formats the API owns (for example ISO-string
    // expiresAt values). Neither is needed while every client access is denied.
    expect(code).not.toMatch(/request\.auth|request\.time|resource\.data|\bfunction\b|\bget\(|\bexists\(/);
  });

  it('matches every path with a single recursive default deny', () => {
    const matches = [...code.matchAll(/\bmatch\s+(\S+)\s*\{/g)].map((m) => m[1]);
    expect(matches).toEqual(['/databases/{database}/documents', '/{document=**}']);
    expect(statements.map((s) => s.text)).toEqual(['allow read, write: if false;']);
  });

  it('ends with an explicit default deny', () => {
    expect(code).toMatch(/match\s+\/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });
});

describe('firebase.json', () => {
  it('points at the rules and index files and configures nothing else for deployment', () => {
    expect(firebaseJson.firestore).toEqual({ rules: 'firestore.rules', indexes: 'firestore.indexes.json' });
    expect(existsSync(here('../firestore.rules'))).toBe(true);
    expect(existsSync(here('../firestore.indexes.json'))).toBe(true);
    expect(Object.keys(firebaseJson).sort()).toEqual(['emulators', 'firestore']);
  });
});

describe('firestore.indexes.json', () => {
  const ORDERS = new Set(['ASCENDING', 'DESCENDING']);

  it('only contains well-formed composite indexes', () => {
    expect(Array.isArray(indexesJson.indexes)).toBe(true);
    const seen = new Set<string>();
    for (const index of indexesJson.indexes) {
      expect(typeof index.collectionGroup).toBe('string');
      expect(['COLLECTION', 'COLLECTION_GROUP']).toContain(index.queryScope);
      // Single-field indexes are automatic; the CLI rejects them in "indexes".
      expect(index.fields.length).toBeGreaterThanOrEqual(2);
      for (const field of index.fields) {
        expect(typeof field.fieldPath).toBe('string');
        const modes = ['order', 'arrayConfig', 'vectorConfig'].filter((k) => k in field);
        expect(modes).toHaveLength(1);
        if ('order' in field) expect(ORDERS.has(String(field.order))).toBe(true);
      }
      const key = JSON.stringify(index);
      expect(seen.has(key), 'duplicate index').toBe(false);
      seen.add(key);
    }
  });

  it('contains the composite indexes required by the API queries', () => {
    const signature = (i: (typeof indexesJson.indexes)[number]): string =>
      `${i.collectionGroup}:${i.queryScope}:` + i.fields.map((f) => `${String(f.fieldPath)} ${String(f.order)}`).join(',');
    const signatures = indexesJson.indexes.map(signature);
    // The composite indexes of services/api/app/store/firestore.py, and nothing else.
    expect(signatures.sort()).toEqual(
      [
        // GET /v1/passports, export, deletion: ownerUid == uid ORDER BY createdAt DESC (then __name__ DESC)
        'passports:COLLECTION:ownerUid ASCENDING,createdAt DESCENDING',
        // POST /v1/passports active cap: count(ownerUid == uid AND status == 'active' AND expiresAt > now)
        'passports:COLLECTION:ownerUid ASCENDING,status ASCENDING,expiresAt ASCENDING',
        // GET /v1/clinician/athletes: clinicianUid == uid AND status == 'active' AND expiresAt > now LIMIT n
        'passports:COLLECTION:clinicianUid ASCENDING,status ASCENDING,expiresAt ASCENDING',
        // Reviews of given assessments: assessmentId IN [...] ORDER BY createdAt DESC LIMIT n
        'reviews:COLLECTION:assessmentId ASCENDING,createdAt DESCENDING',
      ].sort(),
    );
  });

  it('only exempts large, never-queried fields from single-field indexing, at the paths the API writes', () => {
    const overrides = indexesJson.fieldOverrides ?? [];
    const exempted = overrides.filter((o) => o.indexes.length === 0).map((o) => `${o.collectionGroup}.${o.fieldPath}`);
    // users/{uid}/assessments/{id}.record (AssessmentRecord without replay), .../replay/{i}.data (compressed
    // replay chunks), passports/{id}/notes/{id}.text.
    expect(exempted.sort()).toEqual(['assessments.record', 'notes.text', 'replay.data']);
    for (const o of overrides) expect(o.ttl ?? false).toBe(false);
    // Fields the API filters or orders on must keep their automatic indexes.
    const queried = ['createdAt', 'startedAt', 'ownerUid', 'clinicianUid', 'status', 'expiresAt', 'assessmentId', 'grantId', 'i', 'summary'];
    for (const o of overrides) expect(queried).not.toContain(o.fieldPath);
  });

  it('exempts fields that the API actually stores (store/firestore.py)', () => {
    const store = readFileSync(here('../../services/api/app/store/firestore.py'), 'utf8');
    expect(store).toContain('"record": body,');
    expect(store).toMatch(/collection\("replay"\)\.document\(str\(index\)\), \{"i": index, "data": chunk\}/);
    expect(store).toMatch(/def _notes\(self, grant_id: str\)[\s\S]*?collection\("notes"\)/);
  });
});
