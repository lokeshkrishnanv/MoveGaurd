# Firebase: reference for MoveGuard (client auth, Admin SDK, Firestore, rules)

| Piece | Version used here | Where verified |
|---|---|---|
| JS SDK `firebase` | **13.5.0**: `@firebase/app` 0.16.8, `@firebase/auth` 1.13.12, `@firebase/util` 1.15.4 | `node_modules/@firebase/auth/dist/auth-public.d.ts`, bundle source, runtime probe |
| `@firebase/rules-unit-testing` | **6.0.0** (peer `firebase ^13.0.0`) | `dist/src/public_types/index.d.ts` |
| Python `firebase-admin` | **7.8.0** (Python ≥ 3.10; pulls `google-cloud-firestore>=2.34.1` and **pins `httpx[http2]==0.28.1`**) | wheel source + offline tests in a throwaway venv |
| `google-cloud-firestore` | 2.34.3 | wheel source + offline query construction |
| Firebase CLI (emulators) | not installed here. Latest is 15.39.0 (2026-12-10) | CLI release notes |

Evidence in `.agent-builds/research-platform/`:
- `scripts/firebase-probe.mjs` and `fb-probe/`: real Vite builds of auth-only pages run in Chrome 158, with external hosts blocked. Results are in `out/firebase-probe.json`.
- `examples/src/firebase-auth.ts` and `rules.test.example.ts`: type-checked with the repo's tsconfig.
- `examples/py/verify_python.py`: the Admin SDK and Firestore snippets, run offline. Results are in `out/python-verify.json`.

Not verified (no Firebase project, no emulator, no Java here): live sign-in responses, rules compilation and execution, and Admin calls that need Google APIs.

---

## 1. Client authentication (modular JS, auth only)

### 1.1 Initialise once, without the popup/redirect machinery
```ts
import { FirebaseError, initializeApp, type FirebaseOptions } from 'firebase/app';
import { browserLocalPersistence, initializeAuth, type Auth } from 'firebase/auth';

let authInstance: Auth | null = null;
export function getMoveGuardAuth(options: FirebaseOptions): Auth {   // module-level singleton
  if (authInstance) return authInstance;
  const app = initializeApp(options);       // { apiKey, authDomain, projectId, appId } from VITE_FIREBASE_*
  authInstance = initializeAuth(app, { persistence: browserLocalPersistence });
  authInstance.useDeviceLanguage();         // reset/verification emails in the browser language
  return authInstance;
}
```
Verified facts:
- **`getAuth(app)`** equals `initializeAuth(app, { popupRedirectResolver: browserPopupRedirectResolver, persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] })` (bundle source). We only use email/password, so the resolver is dead weight.
- **Bundle size** (Vite 8 production build: `firebase/app` + `firebase/auth` using `onAuthStateChanged`, `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `sendPasswordResetEmail`):

  | Init | Size | gzip |
  |---|---|---|
  | `getAuth` | 116.9 kB | 34.7 kB |
  | `initializeAuth` + `browserLocalPersistence` | 92.2 kB | 27.1 kB |

- **Network at startup is none** for both variants. Requests happen only on operations. Storage effects:
  - `getAuth` creates IndexedDB `firebaseLocalStorageDb`.
  - Both create IndexedDB `firebase-heartbeat-database` (the SDK's daily heartbeat, sent as the `X-Firebase-Client` header).
  - With `browserLocalPersistence` the signed-in user lives in localStorage `firebase:authUser:<apiKey>:[DEFAULT]`. `signOut()` removes it.
  - "Delete my data" should also delete the `firebase-heartbeat-database` and `firebaseLocalStorageDb` IndexedDBs if they exist.
- Calling `initializeAuth(app, deps)` again returns the same instance when `deps` are deep-equal, and throws **`auth/already-initialized`** otherwise. `initializeApp(opts)` twice with different options throws **`app/duplicate-app`**. Under React StrictMode or HMR, keep both calls at module scope or behind the singleton above.
- Persistence objects: `browserLocalPersistence` (localStorage), `browserSessionPersistence`, `indexedDBLocalPersistence`, `inMemoryPersistence`, and `browserCookiePersistence` (type `'COOKIE'`, `@beta`, *"requires companion middleware"*; don't use it). You can switch later with `setPersistence(auth, p)`.
- Do **not** import `firebase/firestore`, `firebase/compat/*`, or `firebase/analytics` in the client. The API is the only data path.
- Avoid the **`AuthErrorCodes`** map. The d.ts says *"you can't tree-shake individual keys in the map"*. Compare string literals instead.

### 1.2 Session state
```ts
onAuthStateChanged(auth, nextOrObserver, error?, completed?): Unsubscribe  // sign-in / sign-out only
onIdTokenChanged(auth, nextOrObserver, error?, completed?): Unsubscribe    // + token refreshes
beforeAuthStateChanged(auth, callback: (user: User | null) => void | Promise<void>, onAbort?): Unsubscribe
auth.authStateReady(): Promise<void>      // resolves once persistence is read (works offline — verified)
auth.currentUser: User | null
```
- Per the d.ts, the `error` and `completed` callbacks of both listeners are *"Deprecated. This callback is never triggered."* Catch errors from the promise-returning calls instead.
- `onIdTokenChanged` *"will not be triggered automatically upon ID token expiration."* Call `getIdToken(user)` before **every** API request. It *"returns the current token if it has not expired or if it will not expire in the next five minutes. Otherwise, this will refresh the token"*.
- With no persisted user, the first callback delivers `null`, verified offline. Show a neutral "loading" state until that first callback or until `authStateReady()` resolves.
- The SDK **signs the user out by itself** when a token refresh fails with `auth/user-disabled` or `auth/user-token-expired` (bundle `_isUserInvalidated`). Plain network failures during refresh do *not* sign out.

### 1.3 Operations (exact signatures from the d.ts)
```ts
createUserWithEmailAndPassword(auth: Auth, email: string, password: string): Promise<UserCredential>
signInWithEmailAndPassword(auth: Auth, email: string, password: string): Promise<UserCredential>
sendPasswordResetEmail(auth: Auth, email: string, actionCodeSettings?: ActionCodeSettings): Promise<void>
sendEmailVerification(user: User, actionCodeSettings?: ActionCodeSettings | null): Promise<void>
signOut(auth: Auth): Promise<void>
getIdToken(user: User, forceRefresh?: boolean): Promise<string>
getIdTokenResult(user: User, forceRefresh?: boolean): Promise<IdTokenResult>
reauthenticateWithCredential(user: User, credential: AuthCredential): Promise<UserCredential>
EmailAuthProvider.credential(email: string, password: string): EmailAuthCredential   // static
deleteUser(user: User): Promise<void>            // we delete server-side instead (DELETE /v1/me)
updatePassword(user: User, newPassword: string): Promise<void>
validatePassword(auth: Auth, password: string): Promise<PasswordValidationStatus> // only meaningful if a password policy is configured
connectAuthEmulator(auth: Auth, url: string, options?: { disableWarnings: boolean }): void
interface IdTokenResult { authTime: string; expirationTime: string; issuedAtTime: string;  // UTC date strings
  signInProvider: string | null; signInSecondFactor: string | null; token: string; claims: ParsedToken }
interface ParsedToken { exp?: string; sub?: string; auth_time?: string; iat?: string; firebase?: {...}; [key: string]: unknown }
interface ActionCodeSettings { url: string; handleCodeInApp?: boolean; linkDomain?: string; /* android, iOS, dynamicLinkDomain */ }
```
- **The client SDK does not validate input locally.** A malformed email and an empty password were both sent to the server (verified). Validate in the form: email format, password ≥ 10 characters as the product rule. The server's own minimum is 6 (`auth/weak-password`).
- Endpoints observed:
  - `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword`, `…:signUp`, and `…:sendOobCode`.
  - Token refresh goes to `https://securetoken.googleapis.com` (from SDK knowledge; not exercised without a project).
  - **CSP `connect-src`** must list both hosts, as `infra-firebase.md` already plans. The popup/redirect hosts are not needed.
- Request headers sent: `X-Client-Version: Chrome/JsCore/13.5.0/FirebaseCore-web`, `X-Firebase-Client` (heartbeat), and `X-Firebase-gmpid` (the app id).
- After `reauthenticateWithCredential`, the SDK stores the **new ID token**, which carries a fresh `auth_time`, and notifies `onIdTokenChanged` (bundle `_updateTokensIfNecessary`). The next plain `getIdToken(user)` already passes the API's 10-minute recent-auth check. No forced refresh is needed.
- Custom claims set by the Admin SDK reach the client only after a token refresh. After an admin marks a clinician as verified, call `getIdTokenResult(user, true)` or wait up to an hour.
- Offline, every call rejects with **`auth/network-request-failed`** (verified). The SDK's request timeout is `Delay(30000, 60000)` (bundle):
  - **30 s** in browsers;
  - **5 s** when `navigator.onLine` is false;
  - 60 s only on Cordova/React Native.

### 1.4 Error codes and mapping to `AuthErrorCode` (apps/app/src/services/auth/types.ts)
| Firebase `err.code` | When | Map to |
|---|---|---|
| `auth/invalid-credential` | wrong email **or** password when email-enumeration protection is on. That is the **default for projects created on/after 2023-09-15**: server `INVALID_LOGIN_CREDENTIALS` | `invalid_credentials` |
| `auth/wrong-password`, `auth/user-not-found` | same, protection off (older projects) | `invalid_credentials` (never reveal which) |
| `auth/missing-password` | empty password | `invalid_credentials` (or catch it in the form) |
| `auth/email-already-in-use` | sign-up with an existing email. Still returned with protection on (`EMAIL_EXISTS`) | `email_in_use` |
| `auth/weak-password` | fewer than 6 characters | `weak_password` |
| `auth/password-does-not-meet-requirements` | a configured password policy failed | `weak_password` |
| `auth/invalid-email` | malformed email | `invalid_email` |
| `auth/too-many-requests` | throttled (also `RESET_PASSWORD_EXCEED_LIMIT`) | `too_many_requests` |
| `auth/network-request-failed` | offline, DNS, CSP block, timeout | `network` |
| `auth/requires-recent-login` | sensitive client-side operation on a stale session | `requires_recent_login` |
| `auth/user-disabled` | account disabled by an admin | `unknown` → "Account disabled" copy |
| `auth/operation-not-allowed` | Email/Password provider not enabled | `unknown` (setup problem) |
| `auth/admin-restricted-operation` | sign-up disabled in the console | `unknown` |

Unknown server codes are lower-kebab-cased automatically (e.g. `WEAK_PASSWORD : …` → `auth/weak-password` with the server message).

With enumeration protection on, `sendPasswordResetEmail` **resolves for unknown emails** and sends nothing. The UI must always show the same "If an account exists, we sent a link" message.

```ts
export function mapAuthError(err: unknown): AuthErrorCode {      // string literals, tree-shake friendly
  const code = err instanceof FirebaseError ? err.code : '';
  switch (code) {
    case 'auth/invalid-credential': case 'auth/wrong-password': case 'auth/user-not-found': case 'auth/missing-password':
      return 'invalid_credentials';
    case 'auth/email-already-in-use': return 'email_in_use';
    case 'auth/weak-password': case 'auth/password-does-not-meet-requirements': return 'weak_password';
    case 'auth/invalid-email': return 'invalid_email';
    case 'auth/too-many-requests': return 'too_many_requests';
    case 'auth/network-request-failed': return 'network';
    case 'auth/requires-recent-login': return 'requires_recent_login';
    default: return 'unknown';
  }
}
```

### 1.5 Service sketch (full verified file: `examples/src/firebase-auth.ts`)
```ts
import { createUserWithEmailAndPassword, EmailAuthProvider, getIdToken, getIdTokenResult, onIdTokenChanged,
  reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,
  type Auth, type Unsubscribe, type User } from 'firebase/auth';

export const watchSession = (auth: Auth, onChange: (u: User | null) => void): Unsubscribe => onIdTokenChanged(auth, (u) => onChange(u));

export async function signUp(auth: Auth, email: string, password: string): Promise<User> {
  const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
  sendEmailVerification(user).catch(() => undefined);   // optional; never fail sign-up on it
  return user;
}
export async function requestPasswordReset(auth: Auth, email: string): Promise<void> {
  try { await sendPasswordResetEmail(auth, email.trim()); }
  catch (err) {                                        // projects without enumeration protection
    const code = err instanceof FirebaseError ? err.code : '';
    if (code === 'auth/user-not-found' || code === 'auth/invalid-email') return;
    throw err;
  }
}
export async function reauthenticate(auth: Auth, password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('No signed-in email/password user');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
}
export async function readRoleClaims(user: User, forceRefresh = false) {
  const r = await getIdTokenResult(user, forceRefresh);
  return { role: r.claims['role'] === 'clinician' ? 'clinician' : 'athlete', clinicianVerified: r.claims['clinicianVerified'] === true,
           authTimeMs: Date.parse(r.authTime) } as const;
}
export const currentIdToken = (auth: Auth, force = false) => (auth.currentUser ? getIdToken(auth.currentUser, force) : Promise.resolve(null));
// signIn = signInWithEmailAndPassword(auth, email.trim(), password); signOut(auth) clears the persisted user.
```
Client claims are for **UI only**. The API enforces roles from the verified token.

## 2. Admin SDK (Python, `services/api`)

### 2.1 Initialise
```python
import firebase_admin
from firebase_admin import auth, credentials, firestore

app = firebase_admin.initialize_app(options={"projectId": settings.FIREBASE_PROJECT_ID})  # credential=None → ADC
# initialize_app(credential=None, options=None, name='[DEFAULT]'); options keys: projectId, httpTimeout (default 120 s),
# serviceAccountId, databaseURL, storageBucket, databaseAuthVariableOverride. A second call with the same name → ValueError.
```
- With `credential=None` the SDK uses `credentials.ApplicationDefault()`. On Cloud Run that is the service account, via the metadata server. Locally, use `gcloud auth application-default login` or `GOOGLE_APPLICATION_CREDENTIALS=/path/sa.json`.
- The project ID is resolved from `options.projectId`, then from the credential's project, then from env `GOOGLE_CLOUD_PROJECT` or `GCLOUD_PROJECT`. If `options` is omitted, the `FIREBASE_CONFIG` env var (JSON or a file path) is read.
- **Verified gotcha:** without usable credentials, the first `auth.*` call, **including `verify_id_token`**, raises **`google.auth.exceptions.DefaultCredentialsError`**. It is not a `FirebaseError` and not a `ValueError`. Treat it as **503 `not_configured`** and never as 401. Probe at startup, for example by constructing the auth client in a try/except and logging a safe message.

### 2.2 `verify_id_token`
```python
# firebase_admin.auth (verified signature)
def verify_id_token(id_token, app=None, check_revoked=False, clock_skew_seconds=0) -> dict: ...
```
- It is synchronous and blocking (it fetches and caches Google's public certificates, and with `check_revoked=True` it also does a `get_user` HTTP call **every time**). Run it with `run_in_threadpool`.
- `check_revoked=True` raises `RevokedIdTokenError` if the token was issued before the user's `tokens_valid_after_timestamp`, and `UserDisabledError` for disabled users.
- `clock_skew_seconds` must be in 0..60. Use about 5–10 to tolerate small container clock drift.
- Returned claims (standard Firebase ID token):
  - `uid` (also `sub`) and `email`
  - `email_verified`
  - `auth_time` (**int seconds**; for `require_recent_auth`, use `time.time() - claims["auth_time"] <= 600`)
  - `iat`, `exp`, `firebase.sign_in_provider`
  - custom claims at **top level** (`claims.get("role")`, `claims.get("clinicianVerified")`)

Exceptions (classes, MRO and messages verified offline):

| Raised | Class (MRO) | When | API mapping |
|---|---|---|---|
| `ValueError` | builtin | empty/None token (`Illegal ID token provided…`), `clock_skew_seconds` outside 0–60, non-bool `check_revoked` | 401 (token) / 500 (programming) |
| `auth.InvalidIdTokenError` | `InvalidArgumentError → FirebaseError` | malformed (`Wrong number of segments in token`), bad signature, wrong project/audience | 401 |
| `auth.ExpiredIdTokenError` | subclass of `InvalidIdTokenError` | expired | 401 (client refreshes and retries once) |
| `auth.RevokedIdTokenError` | subclass of `InvalidIdTokenError` | revoked and `check_revoked=True` | 401 |
| `auth.UserDisabledError` | `InvalidArgumentError` (**not** an `InvalidIdTokenError`) | disabled user and `check_revoked=True` | 401 |
| `auth.CertificateFetchError` | `UnknownError → FirebaseError` | could not fetch the public keys | 503 `service_unavailable` |
| `google.auth.exceptions.DefaultCredentialsError` | `GoogleAuthError` | no ADC/credentials | 503 `not_configured` |
| `auth.UserNotFoundError` | `NotFoundError → FirebaseError` | `check_revoked` lookup for a deleted user | 401 |

```python
from firebase_admin import exceptions as fb_exc
from google.auth.exceptions import DefaultCredentialsError

def verify(token: str) -> dict:
    try:
        return auth.verify_id_token(token, check_revoked=True, clock_skew_seconds=10)
    except (ValueError, auth.InvalidIdTokenError, auth.UserDisabledError, auth.UserNotFoundError):
        raise Unauthenticated()          # covers Expired/Revoked (subclasses)
    except auth.CertificateFetchError:
        raise ServiceUnavailable()
    except DefaultCredentialsError:
        raise NotConfigured()
    except fb_exc.FirebaseError:
        raise ServiceUnavailable()
```

### 2.3 Claims, revocation, deletion
```python
auth.set_custom_user_claims(uid, custom_claims, app=None)   # dict or JSON str; None clears all custom claims
auth.revoke_refresh_tokens(uid, app=None)                   # existing ID tokens stay valid ≤ 1 h unless check_revoked=True
auth.delete_user(uid, app=None)                             # UserNotFoundError if absent
auth.get_user(uid) / auth.get_user_by_email(email)          # UserRecord: uid, email, email_verified, disabled, custom_claims, tokens_valid_after_timestamp
```
- `set_custom_user_claims` raises `ValueError` for reserved claims (`Claim "sub" is reserved, and must not be set.`; the reserved set is `acr amr at_hash aud auth_time azp cnf c_hash exp iat iss jti nbf nonce sub firebase`), for payloads over 1000 characters of JSON (`Custom claims payload must not exceed 1000 characters.`), and for non-objects. All verified offline.
- Setting claims **replaces** the whole custom-claims object. Read `get_user(uid).custom_claims`, merge, then write.
- Clinician verification script: `set_custom_user_claims(uid, {**existing, "role": "clinician", "clinicianVerified": True})`, then `revoke_refresh_tokens(uid)` so the change is picked up at the next sign-in. MoveGuard's `services/api/scripts/set_clinician_claims.py` always revokes, refuses an account whose email is unverified, different from the confirmed address, or disabled, and can add a `clinicianProfession` claim. The API counts the role only when the token's `email_verified` is true.
- Account deletion order in MoveGuard (`services/api/app/services/account.py`): revoke the user's passports → release the shares bound to them as a clinician → delete `users/{uid}/**` and their passports with notes → `auth.delete_user(uid)` → sweep once more for writes that raced the deletion. Each step is idempotent, so a retry can finish a partial deletion.

### 2.4 Firestore (google-cloud-firestore 2.34.3 via `firestore.client()`)
```python
db = firestore.client()                       # firebase_admin.firestore.client(app=None, database_id=None) → google.cloud.firestore.Client
from google.cloud.firestore import FieldFilter, Query, SERVER_TIMESTAMP, transactional

# Query + cursor pagination (newest first) — verified to construct offline
q = (db.collection("users").document(uid).collection("assessments")
       .order_by("createdAt", direction=Query.DESCENDING).limit(page_size + 1))
if cursor_created_at is not None:
    q = q.start_after({"createdAt": cursor_created_at})   # or .start_after(last_snapshot)
docs = list(q.stream())                                    # next page exists if len(docs) > page_size

grants = (db.collection("passports")
            .where(filter=FieldFilter("ownerUid", "==", uid))   # positional where(...) emits a UserWarning:
            .order_by("createdAt", direction=Query.DESCENDING))  # "Detected filter using positional arguments…"
```
- `order_by(field_path, direction=Query.ASCENDING)` uses `Query.ASCENDING == "ASCENDING"` and `Query.DESCENDING == "DESCENDING"`.
- Other query methods: `limit(n)`, `limit_to_last(n)`, `start_at/start_after/end_before(snapshot | dict | list)`, `select(fields)`, `count()`, and `stream()` / `get()`.
- An opaque `nextCursor` can be the base64 of `{createdAt, id}`. Order by `createdAt` and then `__name__` (document ID) for stable ties.

**Transactions** (reads before writes; auto-retried, `max_attempts` default 5):
```python
@transactional
def claim_grant(transaction, ref, clinician_uid: str, now_iso: str) -> str:   # verified: decorator returns _Transactional
    snap = ref.get(transaction=transaction)          # DocumentReference.get(field_paths=None, transaction=None, ...)
    if not snap.exists:
        return "not_found"
    data = snap.to_dict() or {}
    if data.get("clinicianUid") not in (None, clinician_uid):
        return "forbidden"
    transaction.update(ref, {"clinicianUid": clinician_uid, "claimedAt": now_iso})   # ISO-8601 string, see below
    return "ok"

result = claim_grant(db.transaction(), db.collection("passports").document(grant_hash), uid, iso(now))
# db.transaction(max_attempts=5, read_only=False); transaction.create/set/update/delete mirror WriteBatch.
```
- **MoveGuard does not use `SERVER_TIMESTAMP`.** `claimedAt`, `expiresAt`, `createdAt` and every other stored timestamp is an ISO-8601 UTC string with millisecond precision and a trailing `Z` (`iso()` in `services/api/app/timeutil.py`), the same format as on the wire. That fixed format sorts lexicographically in time order, so the API's queries compare and order these strings directly (for example `expiresAt > now`).
- Idempotent create on `clientSessionId`: inside one transaction, query or get the idempotency document. If it exists, return the stored record. Otherwise `transaction.create(...)` both the record and the key document.
- The function must be side-effect free because it can run up to 5 times.

**Batches and bulk deletion:**
```python
batch = db.batch(); batch.set(ref, data); batch.update(ref2, {...}); batch.delete(ref3); batch.commit()
deleted: int = db.recursive_delete(db.collection("users").document(uid))    # (reference, *, bulk_writer=None, chunk_size=5000)
```
- Sentinels: `SERVER_TIMESTAMP`, `DELETE_FIELD`, `Increment(n)`, `ArrayUnion([...])`, `ArrayRemove([...])`.
- Limits from the current quotas page:

  | Limit | Value |
  |---|---|
  | **document size** | **1 MiB (1,048,576 bytes)** |
  | API request size | 10 MiB |
  | transaction | 270 s, with a 60 s idle expiry |
  | field transforms per document per commit | 500 |

  The page no longer lists the old "500 writes per batch" limit.
  **A 1.5 MiB assessment submission cannot be stored as one document.** Store derived features and the replay summary, and drop raw frames or chunk them into sub-documents.
- Tests: set `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` and the Python client talks to the emulator (env var read in `base_client.py`). For the Auth emulator, `FIREBASE_AUTH_EMULATOR_HOST` is read by firebase-admin. Unit tests should use the in-memory store and fake auth.

## 3. Firestore security rules (language reference, applied to MoveGuard)

The Admin SDK **bypasses rules**. Rules only constrain clients. Syntax checked against the official docs. **Not compiled here** (no emulator).

> **MoveGuard's actual rules deny all client access.** `firebase/firestore.rules` is a single recursive `match /{document=**} { allow read, write: if false; }`: every read and write goes through the API. Direct reads would ignore refresh-token revocation and skip the API's rate limits and projections, and the API stores timestamps as ISO strings (§2.4), which the `expiresAt > request.time` comparison below would not accept. The sample below documents the rules language (owner reads, a clinician grant check); it is not deployed.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function isVerifiedClinician() {
      return signedIn() && request.auth.token.role == 'clinician' && request.auth.token.clinicianVerified == true;
    }
    match /users/{uid} {
      allow read: if signedIn() && request.auth.uid == uid;          // read = get + list
      allow write: if false;                                         // write = create + update + delete
      match /{document=**} {                                         // v2: zero or more segments below users/{uid}
        allow read: if signedIn() && request.auth.uid == uid;
        allow write: if false;
      }
    }
    match /passports/{grantId} {
      function liveGrantForMe() {
        let g = resource.data;                                       // ≤ 10 let bindings per function
        return isVerifiedClinician() && g.clinicianUid == request.auth.uid
          && g.status == 'active' && g.expiresAt > request.time;     // expiresAt must be a Firestore Timestamp
      }
      allow get, list: if liveGrantForMe();
      allow write: if false;
      match /notes/{noteId} {
        allow read: if isVerifiedClinician()
          && get(/databases/$(database)/documents/passports/$(grantId)).data.clinicianUid == request.auth.uid
          && get(/databases/$(database)/documents/passports/$(grantId)).data.status == 'active'
          && get(/databases/$(database)/documents/passports/$(grantId)).data.expiresAt > request.time;
        allow write: if false;
      }
    }
  }
}
```
Language facts:
- **No `rules_version` means the v1 engine.**
- `request.auth.uid` and `request.auth.token.*` give the standard claims plus custom claims (`token.email_verified`, `token.firebase.sign_in_provider`).
- `resource.data` is the stored document. `request.resource.data` is the incoming write.
- Reading a missing field or claim (e.g. `request.auth.token.role` for a user without that claim) is an evaluation error, and the request is denied (fails closed). That is fine for allow rules. Use `'role' in request.auth.token` when you need to branch.
- `request.time` is a timestamp. `duration.value(1, 'h')` and `timestamp.date(...)` exist.
- `get(path)`, `exists(path)`, `getAfter(path)`, and `existsAfter(path)` take a path built with `$(var)`.
- **Document-access calls are limited to 10 per single-document request or query, and 20 per multi-document read, transaction, or batched write.**
  - Exceeding either limit gives permission denied.
  - The docs say *"Some document access calls may be cached, and cached calls do not count towards the limits"*.
  - Every access read is **billed even when the request is denied**.
- Functions cannot recurse. The call depth limit is documented as 20 on the general language page and 10 on the Firestore conditions page, so keep helpers shallow.
- **Rules are not filters.** A `list` query must itself constrain the fields the rule checks, or the whole query is denied. A clinician listing passports needs `where('clinicianUid', '==', uid)`, `where('status', '==', 'active')`, and `where('expiresAt', '>', now)`.
- Large or duplicated rule sets can hit compiler limits (a 250 KB compiled size cap). Keep collection-specific helpers inside their `match` block.

## 4. `firebase.json` and `firestore.indexes.json` (formats from the CLI docs)
```json
{ "firestore": { "rules": "firestore.rules", "indexes": "firestore.indexes.json" },
  "emulators": { "firestore": { "port": 8080 }, "auth": { "port": 9099 }, "ui": { "enabled": false } } }
```
```json
{
  "indexes": [
    { "collectionGroup": "passports", "queryScope": "COLLECTION",
      "fields": [ { "fieldPath": "ownerUid", "order": "ASCENDING" }, { "fieldPath": "createdAt", "order": "DESCENDING" } ] },
    { "collectionGroup": "passports", "queryScope": "COLLECTION",
      "fields": [ { "fieldPath": "clinicianUid", "order": "ASCENDING" }, { "fieldPath": "status", "order": "ASCENDING" } ] }
  ],
  "fieldOverrides": []
}
```
- Each field object takes exactly one of `order` (`ASCENDING`/`DESCENDING`), `arrayConfig: "CONTAINS"`, or `vectorConfig`.
- `queryScope` is `COLLECTION` or `COLLECTION_GROUP`.
- `collectionGroup` is the collection ID, not a path, so `users/{uid}/assessments` → `"assessments"`.
- Optional Standard-edition keys: `apiScope: "ANY_API"` and `density: "SPARSE_ALL"`.
- **Single-field indexes (ASC and DESC) are automatic.** `assessments` ordered by `createdAt DESC` and `routineLogs` by `startedAt DESC` need no entry.
- Composite indexes are needed for equality-plus-order on different fields (`ownerUid ==` + `createdAt` order). Equality-only queries can usually be served by index merging, but a composite index is harmless.
- The sample above is the original pair. MoveGuard's current list is in `firebase/firestore.indexes.json`: four composite indexes (`passports` by owner and `createdAt`, by owner, status and `expiresAt`, by clinician, status and `expiresAt`; `reviews` by `assessmentId` and `createdAt`) and field exemptions for `assessments.record`, `replay.data` and `notes.text` (docs/DEPLOYMENT.md §3).
- Deploy from the repository root, once per project alias: `npx firebase-tools deploy --only firestore:rules,firestore:indexes --config firebase/firebase.json --project <alias>`. Export the live set with `firebase firestore:indexes`.

## 5. Rules unit tests: `@firebase/rules-unit-testing` 6.0.0 (verified API)
```ts
initializeTestEnvironment(config: TestEnvironmentConfig): Promise<RulesTestEnvironment>
interface TestEnvironmentConfig { projectId?: string; hub?: HostAndPort; firestore?: { rules?: string } & (HostAndPort | {}); database?; storage? }
interface RulesTestEnvironment {
  authenticatedContext(user_id: string, tokenOptions?: TokenOptions): RulesTestContext;  // TokenOptions allows custom claims: { role: 'clinician', clinicianVerified: true }
  unauthenticatedContext(): RulesTestContext;
  withSecurityRulesDisabled(callback: (context: RulesTestContext) => Promise<void>): Promise<void>;
  clearFirestore(): Promise<void>; cleanup(): Promise<void>;
}
interface RulesTestContext { firestore(settings?): firebase.firestore.Firestore /* COMPAT type */; database(...); storage(...) }
assertSucceeds<T>(pr: Promise<T>): Promise<T>;  assertFails(pr: Promise<any>): Promise<any>;
```
```ts
// type-checked: examples/src/rules.test.example.ts
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, Timestamp, type Firestore } from 'firebase/firestore';
const db = (ctx: { firestore(): unknown }): Firestore => ctx.firestore() as Firestore; // compat instance; modular fns unwrap it
let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-moveguard',
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
beforeEach(() => env.clearFirestore());
afterAll(() => env.cleanup());
it('clinician reads only a live grant bound to them', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(db(ctx), 'passports/g1'), { ownerUid: 'alice', clinicianUid: 'drc', status: 'active',
      expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000) });
  });
  await assertSucceeds(getDoc(doc(db(env.authenticatedContext('drc', { role: 'clinician', clinicianVerified: true })), 'passports/g1')));
  await assertFails(getDoc(doc(db(env.authenticatedContext('drc', { role: 'clinician', clinicianVerified: false })), 'passports/g1')));
});
```
- **Running these tests requires the Firestore emulator.** This environment has no Java and no firebase-tools, so the tests are written but not run.
  - The emulator needs `firebase-tools` and a **JDK ≥ 21**. CLI v15.10.0 removed support for older Java, and v15.39.0 deprecates Java < 25 ahead of v16. The install page still says "JDK 11 or higher", which is outdated.
  - Typical run, from the repository root: `npx firebase-tools emulators:exec --config firebase/firebase.json --only firestore --project demo-moveguard "npx vitest run --config firebase/vitest.config.ts"`. Firebase CLI is not a repo dependency, so don't add it; document it.
  - MoveGuard's own suite (`firebase/tests/rules.test.ts`) now expects denial for every client, including the bound, verified clinician that the example above lets read. Set `MG_REQUIRE_FIRESTORE_EMULATOR=1` in CI so a missing emulator fails the run instead of skipping the suite.
- If `host`/`port` are omitted, the library reads `FIRESTORE_EMULATOR_HOST`, or discovers the emulator through `FIREBASE_EMULATOR_HUB`. Use a `demo-*` project ID so nothing can touch a real project.
- Vitest needs `environment: 'node'`, and the files must not run in the default jsdom app test run. Keep a separate `firebase/vitest.config.ts`.

## 6. Unverified or open items
- Live behaviour against a real Firebase project: exact server responses, the emails, and token refresh traffic to `securetoken.googleapis.com`.
- Rules compilation and execution, and index deployment.
- Whether the target Firebase project has email-enumeration protection or a password policy enabled. Check in the console. The mapping above handles both.
