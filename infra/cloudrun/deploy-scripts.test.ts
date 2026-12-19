/**
 * Security invariants of infra/cloudrun/deploy.sh and deploy.ps1 that cannot be executed here (no gcloud):
 *
 * - The API goes live only after the live Firestore rules were checked against firebase/firestore.rules
 *   (finding "rules-deployment-not-enforced").
 * - Behind an external Application Load Balancer the API trusts two X-Forwarded-For hops AND accepts traffic
 *   only from the load balancer; with its own URL it trusts one hop (finding "cloudrun-alb-proxy-hops-ingress":
 *   hops 1 behind the balancer gave every client the same rate-limit key, and hops 2 with ingress "all" let a
 *   direct caller choose its key).
 * - API_ENV_FILE cannot override those settings or smuggle an emulator variable into production.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

/** Executable lines only (comments in both languages start with #). */
const code = (source: string): string =>
  source
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');

const scripts = {
  'deploy.sh': {
    source: code(read('./deploy.sh')),
    deployStart: /^cmd_deploy\(\) \{/m,
    rulesCheck: /^\s*check_firestore_rules$/m,
    apiDeploy: /gcloud run deploy "\$SVC_API"/,
  },
  'deploy.ps1': {
    source: code(read('./deploy.ps1')),
    deployStart: /^function Invoke-Deploy \{/m,
    rulesCheck: /^\s*Assert-FirestoreRules$/m,
    apiDeploy: /'run', 'deploy', 'moveguard-api'/,
  },
};

describe('deploy scripts', () => {
  for (const [name, s] of Object.entries(scripts)) {
    const deployBody = s.source.slice(s.source.search(s.deployStart));

    it(`${name}: checks the live Firestore rules before deploying the API`, () => {
      expect(s.source).toContain('infra/cloudrun/check-firestore-rules.mjs');
      expect(s.source).toContain('GOOGLE_OAUTH_ACCESS_TOKEN');
      expect(s.source).toContain('firebaserules.googleapis.com');
      const check = deployBody.search(s.rulesCheck);
      expect(check).toBeGreaterThan(0);
      expect(deployBody.search(s.apiDeploy)).toBeGreaterThan(check);
    });

    it(`${name}: two trusted proxy hops only together with load-balancer-only ingress`, () => {
      // Exactly two configurations exist, and each sets ingress and hops together.
      const direct = /ingress\s*=\s*'?all'?\s+\$?hops\s*=\s*'?1'?/;
      const balanced = /ingress\s*=\s*'?internal-and-cloud-load-balancing'?\s+\$?hops\s*=\s*'?2'?/;
      expect(deployBody.replace(/[$]/g, '')).toMatch(direct);
      expect(deployBody.replace(/[$]/g, '')).toMatch(balanced);
      expect(deployBody).toMatch(/TRUSTED_PROXY_HOPS: \$\((yq "\$hops"|ConvertTo-YamlScalar \$hops)\)/);
      // The API's ingress is never hard-coded again.
      const apiDeploy = deployBody.slice(deployBody.search(s.apiDeploy));
      const apiCall = apiDeploy.slice(0, apiDeploy.search(/--env-vars-file/));
      expect(apiCall).toMatch(/--ingress[" ',]+\$ingress/);
      expect(apiCall).not.toMatch(/--ingress[" ',]+all/);
      // The load balancer mode needs the load balancer's URL for the API.
      expect(s.source).toMatch(/API_BEHIND_LOAD_BALANCER=true needs API_URL/);
    });

    it(`${name}: API_ENV_FILE cannot override managed settings or set emulator variables`, () => {
      const pattern = /'\^(?:\[\[:space:\]\]\*|\\s\*)\(ENVIRONMENT\|FIREBASE_PROJECT_ID\|ALLOWED_ORIGINS\|TRUSTED_PROXY_HOPS\|\[A-Z_\]\*_EMULATOR_HOST\)/;
      expect(s.source).toMatch(pattern);
      expect(s.source).toMatch(/API_ENV_FILE must not set ENVIRONMENT, FIREBASE_PROJECT_ID, ALLOWED_ORIGINS, TRUSTED_PROXY_HOPS or \*_EMULATOR_HOST/);
    });
  }

  it('the API identity gets only the Firebase Auth permissions the API uses (finding "cloudrun-api-firebaseauth-admin-overgrant")', () => {
    // The API calls exactly two Admin Auth functions: verify_id_token(check_revoked=True) reads the user, and
    // delete_user deletes it. Custom claims are set by an operator with their own credentials.
    const apiDir = fileURLToPath(new URL('../../services/api/app/', import.meta.url));
    const calls = new Set<string>();
    for (const file of ['auth.py', 'accounts.py']) {
      for (const m of readFileSync(apiDir + file, 'utf8').matchAll(/\bauth\.([a-z_]+)\(/g)) calls.add(m[1]);
    }
    expect([...calls].sort()).toEqual(['delete_user', 'verify_id_token']);

    expect(scripts['deploy.sh'].source).toContain('API_AUTH_PERMISSIONS=firebaseauth.users.get,firebaseauth.users.delete');
    expect(scripts['deploy.ps1'].source).toContain("$ApiAuthPermissions = 'firebaseauth.users.get,firebaseauth.users.delete'");
    for (const [name, s] of Object.entries(scripts)) {
      const granted = [...s.source.matchAll(/add-iam-policy-binding[\s\S]*?--role['"]?[,\s]+['"]?([^'"\s]+)/g)].map((m) => m[1]);
      expect(new Set(granted), name).toEqual(
        name === 'deploy.sh'
          ? new Set(['roles/datastore.user', 'projects/${PROJECT_ID}/roles/${API_AUTH_ROLE}', 'roles/secretmanager.secretAccessor'])
          : new Set(['roles/datastore.user', 'projects/$ProjectId/roles/$ApiAuthRole', 'roles/secretmanager.secretAccessor']),
      );
      // The broad role is only ever removed (from projects set up by earlier versions), never granted.
      const removed = [...s.source.matchAll(/remove-iam-policy-binding[\s\S]*?--role['"]?[,\s]+['"]?([^'"\s]+)/g)].map((m) => m[1]);
      expect(removed, name).toEqual(['roles/firebaseauth.admin']);
    }
  });

  it('deploy.sh and deploy.ps1 accept the same values for API_BEHIND_LOAD_BALANCER', () => {
    expect(scripts['deploy.sh'].source).toContain('true | 1 | yes) API_BEHIND_LOAD_BALANCER=true');
    expect(scripts['deploy.ps1'].source).toContain("@('true', '1', 'yes') -contains $behind");
  });
});
