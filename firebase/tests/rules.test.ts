/**
 * Emulator tests for firebase/firestore.rules, written with @firebase/rules-unit-testing v6.
 *
 * The rules deny every client read and write: the API reads and writes everything through the Admin
 * SDK after its own checks, and no MoveGuard client uses the Firestore SDK. The documents seeded below
 * have the shapes the API writes (services/api/app/store/firestore.py): ISO-8601 string timestamps,
 * reviews with the internal grantId field, grants with the owner's uid, private label and clinician binding.
 * One grant also stores a Firestore timestamp, to show that no storage format opens a grant.
 *
 * They need the Cloud Firestore emulator, which needs a Java runtime and firebase-tools. From the
 * repository root:
 *
 *   npx firebase-tools emulators:exec --config firebase/firebase.json --only firestore \
 *     --project demo-moveguard "npx vitest run --config firebase/vitest.config.ts"
 *
 * `emulators:exec` sets FIRESTORE_EMULATOR_HOST for the command it runs. Without an emulator this
 * suite is reported as skipped. Set MG_REQUIRE_FIRESTORE_EMULATOR=1 (for example in CI) to make a
 * missing emulator fail the run instead.
 *
 * Documents are read and written with the compat Firestore API because that is the type
 * `RulesTestContext.firestore()` returns.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

type Db = firebase.firestore.Firestore;
type DocData = Record<string, unknown>;

const PROJECT_ID = 'demo-moveguard';
const RULES = readFileSync(fileURLToPath(new URL('../firestore.rules', import.meta.url)), 'utf8');
const EMULATOR_AVAILABLE = Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_EMULATOR_HUB);
const EMULATOR_REQUIRED = process.env.MG_REQUIRE_FIRESTORE_EMULATOR === '1';
const DAY_MS = 24 * 60 * 60 * 1000;

const ALICE = 'alice-uid'; // athlete who owns the data and the passports
const BOB = 'bob-uid'; // another athlete
const CLIN = 'clin-uid'; // verified clinician that Alice's grants are bound to

// Claims set by services/api/scripts/set_clinician_claims.py on a verified email address.
const VERIFIED_CLINICIAN: TokenOptions = {
  role: 'clinician',
  clinicianVerified: true,
  email: 'clin@example.test',
  email_verified: true,
};

// Production ids are sha256(token); the rules do not depend on the id format.
const GRANT = {
  isoExpiry: 'grant-iso-expiry', // what the API writes
  timestampExpiry: 'grant-timestamp-expiry', // a storage format the API never writes
} as const;

let env: RulesTestEnvironment | undefined;

function testEnv(): RulesTestEnvironment {
  if (!env) throw new Error('The rules test environment was not initialised.');
  return env;
}

const iso = (ms: number): string => new Date(ms).toISOString();
const anonymous = (): Db => testEnv().unauthenticatedContext().firestore();
const signedInAs = (uid: string, claims?: TokenOptions): Db => testEnv().authenticatedContext(uid, claims).firestore();
const owner = (): Db => signedInAs(ALICE, { email: 'alice@example.test', email_verified: true });
const clinician = (): Db => signedInAs(CLIN, VERIFIED_CLINICIAN);

/** A claimed, active, unexpired grant as FirestoreStore.create_grant and claim_grant write it. */
function passportGrant(overrides: DocData = {}): DocData {
  const now = Date.now();
  return {
    id: GRANT.isoExpiry,
    ownerUid: ALICE,
    createdAt: iso(now),
    expiresAt: iso(now + 7 * DAY_MS),
    status: 'active',
    scope: 'all',
    assessmentIds: [],
    include: { displayName: true, activityContexts: false, experienceLevel: false },
    clinicianUid: CLIN,
    claimedAt: iso(now),
    lastViewedAt: null,
    revokedAt: null,
    label: 'Dr Smith - knee (private label)',
    ...overrides,
  };
}

/** Seeds the documents every test starts from, bypassing the rules (as the Admin SDK would). */
async function seed(): Promise<void> {
  await testEnv().withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const now = iso(Date.now());

    await db.doc(`users/${ALICE}`).set({ profile: { displayName: 'Alice' }, createdAt: now, updatedAt: now });
    await db.doc(`users/${ALICE}/assessments/a1`).set({
      id: 'a1',
      clientSessionId: '1b4e28ba-2fa1-41d2-883f-0016d3cca427',
      type: 'squat',
      view: 'frontal',
      createdAt: now,
      status: 'completed',
      summary: { id: 'a1', type: 'squat', status: 'completed' },
      record: { id: 'a1', type: 'squat', painReported: true },
      replayChunks: 1,
      replayEncoding: 'zlib+json',
    });
    await db.doc(`users/${ALICE}/assessments/a1/replay/0`).set({ i: 0, data: 'compressed-bytes' });
    await db.doc(`users/${ALICE}/routines/r1`).set({ id: 'r1', createdAt: now, source: 'planner' });
    await db.doc(`users/${ALICE}/routineLogs/l1`).set({ id: 'l1', routineId: 'r1', startedAt: now });
    // The review as the API stores it: with the internal grantId the API never returns.
    await db.doc(`users/${ALICE}/reviews/rv1`).set({
      id: 'rv1',
      assessmentId: 'a1',
      createdAt: now,
      decision: 'agree',
      rationale: 'Looks controlled.',
      reviewerLabel: 'Your clinician',
      grantId: GRANT.isoExpiry,
    });
    await db.doc(`users/${BOB}`).set({ profile: { displayName: 'Bob' }, createdAt: now });

    const grants: Record<string, DocData> = {
      [GRANT.isoExpiry]: passportGrant(),
      [GRANT.timestampExpiry]: passportGrant({
        id: GRANT.timestampExpiry,
        expiresAt: firebase.firestore.Timestamp.fromMillis(Date.now() + 7 * DAY_MS),
      }),
    };
    for (const [id, data] of Object.entries(grants)) {
      await db.doc(`passports/${id}`).set(data);
      await db.doc(`passports/${id}/notes/n1`).set({ id: 'n1', text: 'Clinician note', createdAt: now });
    }
  });
}

describe.skipIf(!EMULATOR_AVAILABLE)('firestore.rules (Firestore emulator)', () => {
  beforeAll(async () => {
    firebase.firestore.setLogLevel('error');
    env = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: { rules: RULES } });
  });

  beforeEach(async () => {
    await testEnv().clearFirestore();
    await seed();
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  describe('users/{uid} and everything below it', () => {
    it('denies the owner direct reads of their own profile and data (the API serves them)', async () => {
      const db = owner();
      await assertFails(db.doc(`users/${ALICE}`).get());
      await assertFails(db.doc(`users/${ALICE}/assessments/a1`).get());
      await assertFails(db.doc(`users/${ALICE}/assessments/a1/replay/0`).get());
      await assertFails(db.doc(`users/${ALICE}/routines/r1`).get());
      await assertFails(db.doc(`users/${ALICE}/routineLogs/l1`).get());
    });

    it('denies the owner the stored review, which holds the internal grantId', async () => {
      await assertFails(owner().doc(`users/${ALICE}/reviews/rv1`).get());
      await assertFails(owner().collection(`users/${ALICE}/reviews`).get());
    });

    it('denies the owner listing their own subcollections', async () => {
      await assertFails(owner().collection(`users/${ALICE}/assessments`).get());
      await assertFails(owner().collection(`users/${ALICE}/routineLogs`).orderBy('startedAt', 'desc').get());
    });

    it('denies other signed-in users, verified clinicians and unauthenticated clients', async () => {
      for (const db of [signedInAs(BOB), clinician(), anonymous()]) {
        await assertFails(db.doc(`users/${ALICE}`).get());
        await assertFails(db.doc(`users/${ALICE}/assessments/a1`).get());
        await assertFails(db.collection(`users/${ALICE}/assessments`).get());
      }
      await assertFails(owner().collection('users').get());
    });
  });

  describe('passports/{grantId} and passports/{grantId}/notes/**', () => {
    it('denies the bound, verified clinician the grant and its notes, whatever the type of expiresAt', async () => {
      for (const id of Object.values(GRANT)) {
        await assertFails(clinician().doc(`passports/${id}`).get());
        await assertFails(clinician().doc(`passports/${id}/notes/n1`).get());
        await assertFails(clinician().collection(`passports/${id}/notes`).get());
      }
    });

    it('denies the owner and unauthenticated clients, and any listing', async () => {
      await assertFails(owner().doc(`passports/${GRANT.isoExpiry}`).get());
      await assertFails(owner().doc(`passports/${GRANT.isoExpiry}/notes/n1`).get());
      await assertFails(owner().collection('passports').where('ownerUid', '==', ALICE).get());
      await assertFails(clinician().collection('passports').where('clinicianUid', '==', CLIN).get());
      await assertFails(anonymous().doc(`passports/${GRANT.isoExpiry}`).get());
    });
  });

  describe('client writes', () => {
    it('denies the owner creating, updating or deleting their profile and data', async () => {
      const db = owner();
      await assertFails(db.doc(`users/${ALICE}`).set({ profile: { displayName: 'Mallory' } }));
      await assertFails(db.doc(`users/${ALICE}`).update({ 'profile.displayName': 'Mallory' }));
      await assertFails(db.doc(`users/${ALICE}`).delete());
      await assertFails(db.doc(`users/${ALICE}/assessments/forged`).set({ type: 'squat', status: 'completed' }));
      await assertFails(db.doc(`users/${ALICE}/reviews/rv1`).delete());
      await assertFails(db.collection(`users/${ALICE}/routineLogs`).add({ startedAt: 'now' }));
      await assertFails(signedInAs('new-user-uid').doc('users/new-user-uid').set({ createdAt: 'now' }));
    });

    it('denies creating or changing passports and notes, including by the bound clinician', async () => {
      await assertFails(owner().doc('passports/forged').set(passportGrant({ id: 'forged' })));
      await assertFails(owner().doc(`passports/${GRANT.isoExpiry}`).update({ status: 'revoked' }));
      await assertFails(clinician().doc(`passports/${GRANT.isoExpiry}`).update({ expiresAt: 'later' }));
      await assertFails(clinician().doc(`passports/${GRANT.isoExpiry}`).delete());
      const notes = clinician().collection(`passports/${GRANT.isoExpiry}/notes`);
      await assertFails(notes.add({ text: 'Written from the browser' }));
      await assertFails(notes.doc('n1').update({ text: 'Edited' }));
    });

    it('denies unauthenticated writes and writes to unknown collections', async () => {
      await assertFails(anonymous().doc(`users/${ALICE}`).set({ profile: {} }));
      await assertFails(owner().doc('settings/global').set({ open: true }));
    });
  });

  describe('default deny', () => {
    it('denies reads of collections that have no rule', async () => {
      await assertFails(owner().doc('settings/global').get());
      await assertFails(clinician().collection('auditLog').get());
    });
  });
});

describe.runIf(!EMULATOR_AVAILABLE && EMULATOR_REQUIRED)('Firestore emulator requirement', () => {
  it('needs FIRESTORE_EMULATOR_HOST or FIREBASE_EMULATOR_HUB', () => {
    throw new Error(
      'MG_REQUIRE_FIRESTORE_EMULATOR=1 is set but no Firestore emulator is configured. ' +
        'Run the suite through `firebase emulators:exec` (see README.md "Testing").',
    );
  });
});
