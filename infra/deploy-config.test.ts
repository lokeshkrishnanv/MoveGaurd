/**
 * Static invariants for the deployment files, which cannot be executed in the development
 * environment (no Docker, nginx or gcloud there): non-root images, no secret build arguments,
 * secrets kept out of build contexts, and consistency between Cloud Build, the Dockerfiles and the
 * two deploy scripts.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

const dockerfiles = { landing: read('./landing.Dockerfile'), app: read('./app.Dockerfile') };
const cloudbuild = read('./cloudrun/cloudbuild.yaml');
const deploySh = read('./cloudrun/deploy.sh');
const deployPs1 = read('./cloudrun/deploy.ps1');
const envsh = read('./docker/api-origin.envsh');
const headersModule = read('./headers.mjs');
const ignoreFiles = { '.dockerignore': read('../.dockerignore'), 'source.gcloudignore': read('./cloudrun/source.gcloudignore') };

const argNames = (dockerfile: string): string[] => [...dockerfile.matchAll(/^ARG ([A-Z0-9_]+)/gm)].map((m) => m[1]);

describe('Dockerfiles', () => {
  for (const [app, source] of Object.entries(dockerfiles)) {
    describe(app, () => {
      it('is a two-stage build: Node build stage, unprivileged nginx runtime', () => {
        expect(source).toMatch(/^FROM \$\{NODE_IMAGE\} AS build$/m);
        expect(source).toMatch(/^FROM \$\{NGINX_IMAGE\} AS runtime$/m);
        expect(source).toMatch(/^ARG NGINX_IMAGE=nginxinc\/nginx-unprivileged:/m);
        expect(source).toContain('RUN npm ci');
        expect(source).toContain(`npm run build -w @moveguard/${app}`);
      });

      it('pins both base images by digest and pulls no remote Dockerfile frontend', () => {
        expect(source).toMatch(/^ARG NODE_IMAGE=node:24-slim@sha256:[0-9a-f]{64}$/m);
        expect(source).toMatch(/^ARG NGINX_IMAGE=nginxinc\/nginx-unprivileged:stable-alpine@sha256:[0-9a-f]{64}$/m);
        expect(source).not.toMatch(/^# *syntax=/m);
        // Every FROM uses one of the pinned arguments.
        for (const [, image] of source.matchAll(/^FROM (\S+)/gm)) expect(['${NODE_IMAGE}', '${NGINX_IMAGE}']).toContain(image);
      });

      it('ends as the non-root nginx user', () => {
        const users = [...source.matchAll(/^USER (\S+)$/gm)].map((m) => m[1]);
        expect(users.at(-1)).toBe('101');
      });

      it('takes no secret build arguments (every build arg ends up in the public bundle)', () => {
        for (const name of argNames(source)) {
          expect(name, name).not.toMatch(/SECRET|PASSWORD|TOKEN|PRIVATE|CREDENTIAL|GEMINI|ELEVENLABS/);
          if (/KEY/.test(name)) expect(name).toBe('VITE_FIREBASE_API_KEY');
        }
      });

      it('refuses to build without the public site URLs', () => {
        expect(source).toContain('Build args MOVEGUARD_LANDING_URL and MOVEGUARD_APP_URL are required.');
      });
    });
  }

  it('app image: downloads the pose models, records the API origin and installs the entrypoint hook', () => {
    const app = dockerfiles.app;
    expect(app).toContain('RUN npm run fetch:models');
    expect(app).toContain("import { normalizeApiOrigin } from './infra/headers.mjs'");
    expect(app).toContain('COPY infra/docker/api-origin.envsh /docker-entrypoint.d/05-moveguard-api-origin.envsh');
    expect(app).toContain('chmod 0755 /docker-entrypoint.d/05-moveguard-api-origin.envsh');
    expect(app).toMatch(/^ARG VITE_ENABLE_LOCAL_DEVICE_MODE=false$/m);
  });
});

describe('API origin validation', () => {
  it('uses the same origin pattern in the container hook and in infra/headers.mjs', () => {
    expect(envsh).toContain("grep -Eiq '^https?://[a-z0-9.-]+(:[0-9]{1,5})?$'");
    expect(headersModule).toContain('/^https?:\\/\\/[a-z0-9.-]+(:\\d{1,5})?$/i');
    expect(envsh).toContain('*[!A-Za-z0-9.:/-]*');
    expect(envsh).toContain('export API_ORIGIN');
  });
});

describe('build contexts keep secrets out', () => {
  const required = ['.env', '.env.*', '**/.env', '**/.env.*', 'serviceAccount*.json', '**/serviceAccount*.json', '*.key', '*.pem', 'infra/cloudrun/api.env.yaml', 'firebase/.firebaserc'];
  for (const [name, source] of Object.entries(ignoreFiles)) {
    it(`${name} excludes env files, keys and local state`, () => {
      const lines = new Set(source.split('\n').map((l) => l.trim()));
      for (const pattern of required) expect(lines.has(pattern), `${name}: ${pattern}`).toBe(true);
      expect([...lines].some((l) => /^(\*\*\/)?node_modules\/?$/.test(l)), `${name}: node_modules`).toBe(true);
      expect([...lines].some((l) => l.startsWith('!')), `${name}: no re-includes`).toBe(false);
    });
  }
});

describe('Cloud Build config', () => {
  it('declares every substitution it uses', () => {
    const used = new Set([...cloudbuild.matchAll(/\$\{(_[A-Z0-9_]+)\}/g)].map((m) => m[1]));
    const declared = new Set([...cloudbuild.matchAll(/^ {2}(_[A-Z0-9_]+):/gm)].map((m) => m[1]));
    expect([...used].sort()).toEqual([...declared].sort());
  });

  it('only passes build args that the app Dockerfile declares', () => {
    const passed = [...cloudbuild.matchAll(/--build-arg=([A-Z0-9_]+)=/g)].map((m) => m[1]);
    const appArgs = new Set(argNames(dockerfiles.app));
    for (const name of passed) expect(appArgs.has(name), name).toBe(true);
    for (const name of argNames(dockerfiles.landing)) {
      if (!/_IMAGE$/.test(name)) expect(passed, name).toContain(name);
    }
  });
});

describe('deploy scripts', () => {
  for (const [name, source] of Object.entries({ 'deploy.sh': deploySh, 'deploy.ps1': deployPs1 })) {
    it(`${name}: least-privilege identities, pinned secrets, shared build config`, () => {
      // The API reads and deletes users through a custom role (moveguardApiAuthUsers), never roles/firebaseauth.admin.
      for (const role of ['roles/datastore.user', 'moveguardApiAuthUsers', 'roles/secretmanager.secretAccessor']) {
        expect(source, role).toContain(role);
      }
      const commands = source.replace(/[\\`]\r?\n/g, ' ').split(/\r?\n/);
      for (const command of commands.filter((c) => c.includes('add-iam-policy-binding'))) {
        expect(command).not.toContain('roles/firebaseauth.admin');
      }
      expect(source).not.toMatch(/roles\/(owner|editor)\b/);
      for (const svc of ['moveguard-api', 'moveguard-app', 'moveguard-landing', 'moveguard-web']) expect(source, svc).toContain(svc);
      expect(source).toContain('--set-secrets');
      expect(source).toContain('infra/cloudrun/cloudbuild.yaml');
      expect(source).toContain('infra/cloudrun/source.gcloudignore');
      expect(source).toContain('_VITE_ENABLE_LOCAL_DEVICE_MODE=false');
      // Secrets are never placed in plain environment variables or substitutions.
      expect(source).not.toMatch(/GEMINI_API_KEY=\$|ELEVENLABS_API_KEY=\$/);
      expect(source).not.toMatch(/set-env-vars/);
    });
  }
});
