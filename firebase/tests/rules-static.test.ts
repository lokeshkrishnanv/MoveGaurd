/**
 * Static checks for the Firebase configuration that run without the emulator: the rules never
 * grant a client write, every allow statement is conditional, and the index file is well formed
 * and contains the composite indexes the API's queries need (docs/API.md).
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
const KNOWN_METHODS = new Set(['read', 'get', 'list', ...WRITE_METHODS]);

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
    expect(statements.length).toBeGreaterThanOrEqual(8);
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
    expect(writeStatements.length).toBeGreaterThanOrEqual(4);
    for (const s of writeStatements) expect(s.condition, `client write possible: ${s.text}`).toBe('false');
  });

  it('scopes owner reads to request.auth.uid and clinician reads to verified, bound, active, unexpired grants', () => {
    expect(code).toMatch(/match\s+\/users\/\{uid\}\s*\{/);
    expect(code).toMatch(/request\.auth\.uid\s*==\s*uid/);
    expect(code).toMatch(/match\s+\/passports\/\{grantId\}\s*\{/);
    expect(code).toMatch(/match\s+\/notes\/\{path=\*\*\}\s*\{/);
    expect(code).toMatch(/request\.auth\.token\.get\('role',\s*''\)\s*==\s*'clinician'/);
    expect(code).toMatch(/request\.auth\.token\.get\('clinicianVerified',\s*false\)\s*==\s*true/);
    expect(code).toMatch(/grant\.clinicianUid\s*==\s*request\.auth\.uid/);
    expect(code).toMatch(/grant\.status\s*==\s*'active'/);
    expect(code).toMatch(/grant\.expiresAt\s*>\s*request\.time/);
    expect(code).toMatch(/get\(\/databases\/\$\(database\)\/documents\/passports\/\$\(grantId\)\)\.data/);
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
    // GET /v1/passports: ownerUid == uid ORDER BY createdAt DESC
    expect(signatures).toContain('passports:COLLECTION:ownerUid ASCENDING,createdAt DESCENDING');
    // GET /v1/clinician/athletes: clinicianUid == uid AND status == 'active'
    expect(signatures).toContain('passports:COLLECTION:clinicianUid ASCENDING,status ASCENDING');
  });

  it('only exempts large, never-queried fields from single-field indexing', () => {
    const overrides = indexesJson.fieldOverrides ?? [];
    const exempted = overrides.filter((o) => o.indexes.length === 0).map((o) => `${o.collectionGroup}.${o.fieldPath}`);
    expect(exempted.sort()).toEqual(['assessments.explanation', 'assessments.features', 'assessments.replay', 'notes.text']);
    for (const o of overrides) expect(o.ttl ?? false).toBe(false);
    // Fields the API filters or orders on must keep their automatic indexes.
    const queried = ['createdAt', 'startedAt', 'ownerUid', 'clinicianUid', 'status', 'expiresAt', 'clientSessionId'];
    for (const o of overrides) expect(queried).not.toContain(o.fieldPath);
  });
});
