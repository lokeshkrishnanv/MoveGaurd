/**
 * Emulator tests for firebase/firestore.rules, written with @firebase/rules-unit-testing v6.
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
  assertSucceeds,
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
const CLIN = 'clin-uid'; // verified clinician that some of Alice's grants are bound to
const CLIN_OTHER = 'clin-other-uid'; // verified clinician bound to a different grant

const VERIFIED_CLINICIAN: TokenOptions = { role: 'clinician', clinicianVerified: true };

// Production ids are sha256(token); the rules do not depend on the id format.
const GRANT = {
  active: 'grant-active',
  expired: 'grant-expired',
  revoked: 'grant-revoked',
  unclaimed: 'grant-unclaimed',
  otherClinician: 'grant-other-clinician',
  stringExpiry: 'grant-string-expiry',
  missing: 'grant-does-not-exist',
} as const;

let env: RulesTestEnvironment | undefined;

function testEnv(): RulesTestEnvironment {
  if (!env) throw new Error('The rules test environment was not initialised.');
  return env;
}

const anonymous = (): Db => testEnv().unauthenticatedContext().firestore();
const signedInAs = (uid: string, claims?: TokenOptions): Db => testEnv().authenticatedContext(uid, claims).firestore();
const clinician = (uid: string = CLIN): Db => signedInAs(uid, VERIFIED_CLINICIAN);

function passportGrant(overrides: DocData = {}): DocData {
  const { Timestamp } = firebase.firestore;
  return {
    ownerUid: ALICE,
    scope: 'all',
    assessmentIds: [],
    include: { displayName: true, activityContexts: false, experienceLevel: false },
    createdAt: Timestamp.now(),
    expiresAt: Timestamp.fromMillis(Date.now() + 7 * DAY_MS),
    status: 'active',
    clinicianUid: CLIN,
    ...overrides,
  };
}

/** Seeds the documents every test starts from, bypassing the rules (as the Admin SDK would). */
async function seed(): Promise<void> {
  await testEnv().withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const { Timestamp } = firebase.firestore;
    const now = Timestamp.now();

    await db.doc(`users/${ALICE}`).set({ profile: { displayName: 'Alice' }, createdAt: now });
    await db.doc(`users/${ALICE}/assessments/a1`).set({ type: 'squat', status: 'completed', createdAt: now });
    await db.doc(`users/${ALICE}/routineLogs/l1`).set({ routineId: 'r1', startedAt: now });
    await db.doc(`users/${ALICE}/routines/r1/history/h1`).set({ note: 'nested two levels down' });
    await db.doc(`users/${BOB}`).set({ profile: { displayName: 'Bob' }, createdAt: now });

    const { clinicianUid: _unbound, ...unclaimed } = passportGrant();
    const grants: Record<string, DocData> = {
      [GRANT.active]: passportGrant(),
      [GRANT.expired]: passportGrant({ expiresAt: Timestamp.fromMillis(Date.now() - DAY_MS) }),
      [GRANT.revoked]: passportGrant({ status: 'revoked' }),
      [GRANT.unclaimed]: unclaimed,
      [GRANT.otherClinician]: passportGrant({ clinicianUid: CLIN_OTHER }),
      // ISO strings are the wire format, not the storage format: the rules require a timestamp.
      [GRANT.stringExpiry]: passportGrant({ expiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString() }),
    };
    for (const [id, data] of Object.entries(grants)) {
      await db.doc(`passports/${id}`).set(data);
      await db.doc(`passports/${id}/notes/n1`).set({ text: 'Clinician note', createdAt: now });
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
    it('lets the owner read their profile document', async () => {
      await assertSucceeds(signedInAs(ALICE).doc(`users/${ALICE}`).get());
    });

    it('lets the owner read documents in their subcollections at any depth', async () => {
      const db = signedInAs(ALICE);
      await assertSucceeds(db.doc(`users/${ALICE}/assessments/a1`).get());
      await assertSucceeds(db.doc(`users/${ALICE}/routineLogs/l1`).get());
      await assertSucceeds(db.doc(`users/${ALICE}/routines/r1/history/h1`).get());
    });

    it('lets the owner list their own subcollections', async () => {
      await assertSucceeds(signedInAs(ALICE).collection(`users/${ALICE}/assessments`).get());
      await assertSucceeds(signedInAs(ALICE).collection(`users/${ALICE}/routineLogs`).orderBy('startedAt', 'desc').get());
    });

    it('denies another signed-in user', async () => {
      const db = signedInAs(BOB);
      await assertFails(db.doc(`users/${ALICE}`).get());
      await assertFails(db.doc(`users/${ALICE}/assessments/a1`).get());
      await assertFails(db.collection(`users/${ALICE}/assessments`).get());
    });

    it('denies unauthenticated clients', async () => {
      await assertFails(anonymous().doc(`users/${ALICE}`).get());
      await assertFails(anonymous().doc(`users/${ALICE}/assessments/a1`).get());
    });

    it('denies listing the users collection', async () => {
      await assertFails(signedInAs(ALICE).collection('users').get());
    });

    it('denies a verified clinician direct access to athlete data (the API mediates it)', async () => {
      await assertFails(clinician().doc(`users/${ALICE}`).get());
      await assertFails(clinician().doc(`users/${ALICE}/assessments/a1`).get());
    });
  });

  describe('client writes', () => {
    it('denies the owner creating, updating or deleting their profile', async () => {
      const db = signedInAs(ALICE);
      await assertFails(db.doc(`users/${ALICE}`).set({ profile: { displayName: 'Mallory' } }));
      await assertFails(db.doc(`users/${ALICE}`).update({ 'profile.displayName': 'Mallory' }));
      await assertFails(db.doc(`users/${ALICE}`).delete());
      await assertFails(signedInAs('new-user-uid').doc('users/new-user-uid').set({ createdAt: 'now' }));
    });

    it('denies the owner writing their own subcollections', async () => {
      const db = signedInAs(ALICE);
      await assertFails(db.doc(`users/${ALICE}/assessments/forged`).set({ type: 'squat', status: 'completed' }));
      await assertFails(db.doc(`users/${ALICE}/assessments/a1`).update({ status: 'completed' }));
      await assertFails(db.doc(`users/${ALICE}/assessments/a1`).delete());
      await assertFails(db.collection(`users/${ALICE}/routineLogs`).add({ startedAt: 'now' }));
    });

    it('denies creating or changing passports, including by the bound clinician', async () => {
      await assertFails(signedInAs(ALICE).doc('passports/forged').set(passportGrant()));
      await assertFails(clinician().doc(`passports/${GRANT.active}`).update({ status: 'active' }));
      await assertFails(clinician().doc(`passports/${GRANT.expired}`).update({ expiresAt: 'later' }));
      await assertFails(clinician().doc(`passports/${GRANT.active}`).delete());
    });

    it('denies writing clinician notes from a client, even for an open grant', async () => {
      const notes = clinician().collection(`passports/${GRANT.active}/notes`);
      await assertFails(notes.add({ text: 'Written from the browser' }));
      await assertFails(notes.doc('n1').update({ text: 'Edited' }));
      await assertFails(notes.doc('n1').delete());
    });

    it('denies unauthenticated writes and writes to unknown collections', async () => {
      await assertFails(anonymous().doc(`users/${ALICE}`).set({ profile: {} }));
      await assertFails(signedInAs(ALICE).doc('settings/global').set({ open: true }));
    });
  });

  describe('passports/{grantId} and passports/{grantId}/notes/**', () => {
    it('lets the bound, verified clinician read an active, unexpired grant and its notes', async () => {
      const db = clinician();
      await assertSucceeds(db.doc(`passports/${GRANT.active}`).get());
      await assertSucceeds(db.doc(`passports/${GRANT.active}/notes/n1`).get());
      await assertSucceeds(db.collection(`passports/${GRANT.active}/notes`).get());
    });

    it('denies an expired grant and its notes', async () => {
      await assertFails(clinician().doc(`passports/${GRANT.expired}`).get());
      await assertFails(clinician().doc(`passports/${GRANT.expired}/notes/n1`).get());
      await assertFails(clinician().collection(`passports/${GRANT.expired}/notes`).get());
    });

    it('denies a revoked grant and its notes', async () => {
      await assertFails(clinician().doc(`passports/${GRANT.revoked}`).get());
      await assertFails(clinician().doc(`passports/${GRANT.revoked}/notes/n1`).get());
    });

    it('denies a grant bound to a different clinician', async () => {
      await assertFails(clinician(CLIN).doc(`passports/${GRANT.otherClinician}`).get());
      await assertFails(clinician(CLIN).doc(`passports/${GRANT.otherClinician}/notes/n1`).get());
      await assertFails(clinician(CLIN_OTHER).doc(`passports/${GRANT.active}`).get());
    });

    it('denies a grant that no clinician has claimed yet', async () => {
      await assertFails(clinician().doc(`passports/${GRANT.unclaimed}`).get());
      await assertFails(clinician().doc(`passports/${GRANT.unclaimed}/notes/n1`).get());
    });

    it('denies a grant whose expiry is not stored as a timestamp', async () => {
      await assertFails(clinician().doc(`passports/${GRANT.stringExpiry}`).get());
    });

    it('denies notes under a grant that does not exist', async () => {
      await assertFails(clinician().doc(`passports/${GRANT.missing}/notes/n1`).get());
    });

    it('denies clinicians whose verification claims are missing or malformed', async () => {
      const path = `passports/${GRANT.active}`;
      await assertFails(signedInAs(CLIN, { role: 'clinician', clinicianVerified: false }).doc(path).get());
      await assertFails(signedInAs(CLIN, { role: 'clinician' }).doc(path).get());
      await assertFails(signedInAs(CLIN, { role: 'clinician', clinicianVerified: 'true' }).doc(path).get());
      await assertFails(signedInAs(CLIN, { role: 'athlete', clinicianVerified: true }).doc(path).get());
      await assertFails(signedInAs(CLIN).doc(path).get());
      await assertFails(signedInAs(CLIN, { role: 'clinician', clinicianVerified: false }).doc(`${path}/notes/n1`).get());
    });

    it('denies the owner and unauthenticated clients direct reads (owners use the API)', async () => {
      await assertFails(signedInAs(ALICE).doc(`passports/${GRANT.active}`).get());
      await assertFails(signedInAs(ALICE).doc(`passports/${GRANT.active}/notes/n1`).get());
      await assertFails(anonymous().doc(`passports/${GRANT.active}`).get());
    });

    it('denies unconstrained listing of passports, even for a verified clinician', async () => {
      await assertFails(clinician().collection('passports').get());
      await assertFails(signedInAs(ALICE).collection('passports').where('ownerUid', '==', ALICE).get());
    });
  });

  describe('default deny', () => {
    it('denies reads of collections that have no rule', async () => {
      await assertFails(signedInAs(ALICE).doc('settings/global').get());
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
