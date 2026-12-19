# MoveGuard main application: Vite build on Node (with the self-hosted MediaPipe runtime and pose
# models), static files served by unprivileged nginx.
#
# Build with the repository root as the context:
#   docker build -f infra/app.Dockerfile \
#     --build-arg MOVEGUARD_LANDING_URL=https://www.example.com \
#     --build-arg MOVEGUARD_APP_URL=https://app.example.com \
#     --build-arg VITE_API_BASE_URL=https://api.example.com \
#     --build-arg VITE_FIREBASE_API_KEY=... --build-arg VITE_FIREBASE_AUTH_DOMAIN=... \
#     --build-arg VITE_FIREBASE_PROJECT_ID=... --build-arg VITE_FIREBASE_APP_ID=... \
#     -t moveguard-app .
#   docker run --rm -p 8080:8080 moveguard-app             # then open http://localhost:8080
#
# Every build argument is PUBLIC: it is compiled into the JavaScript bundle. Never pass secrets.
# The CSP connect-src origin defaults to the origin of VITE_API_BASE_URL; override it at run time
# with the API_ORIGIN environment variable only if the browser reaches the API on another origin.
# Base images are pinned by digest (the tag only documents what was pinned), so a re-pushed or compromised tag
# cannot change a build. To update: `docker buildx imagetools inspect node:24-slim` (and the nginx image),
# copy the index digest, rebuild and test. No `# syntax=` line: BuildKit's built-in frontend is used, so no
# Dockerfile frontend image is pulled at build time.

ARG NODE_IMAGE=node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03

# ------------------------------------------------------------------------------------------ build
FROM ${NODE_IMAGE} AS build
WORKDIR /src
ENV CI=true \
    NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_UPDATE_NOTIFIER=false

# Workspace manifests first, so the dependency layer is reused when only source files change.
COPY package.json package-lock.json ./
COPY apps/landing/package.json apps/landing/
COPY apps/app/package.json apps/app/
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
RUN npm ci

# Download the MediaPipe pose models (Apache-2.0) so inference assets are served from our origin.
# Done before copying the sources so this layer stays cached; .dockerignore keeps local copies of
# the models out of the build context.
COPY scripts/fetch-models.mjs scripts/
RUN npm run fetch:models

COPY . .

ARG MOVEGUARD_LANDING_URL
ARG MOVEGUARD_APP_URL
ARG VITE_FIREBASE_API_KEY=
ARG VITE_FIREBASE_AUTH_DOMAIN=
ARG VITE_FIREBASE_PROJECT_ID=
ARG VITE_FIREBASE_APP_ID=
ARG VITE_API_BASE_URL=
# Production default: no device-only fallback. Pass "true" only for an explicitly labelled demo deployment.
ARG VITE_ENABLE_LOCAL_DEVICE_MODE=false
ARG VITE_SUPPORT_EMAIL=
ENV MOVEGUARD_LANDING_URL=${MOVEGUARD_LANDING_URL} \
    MOVEGUARD_APP_URL=${MOVEGUARD_APP_URL} \
    VITE_FIREBASE_API_KEY=${VITE_FIREBASE_API_KEY} \
    VITE_FIREBASE_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN} \
    VITE_FIREBASE_PROJECT_ID=${VITE_FIREBASE_PROJECT_ID} \
    VITE_FIREBASE_APP_ID=${VITE_FIREBASE_APP_ID} \
    VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_ENABLE_LOCAL_DEVICE_MODE=${VITE_ENABLE_LOCAL_DEVICE_MODE} \
    VITE_SUPPORT_EMAIL=${VITE_SUPPORT_EMAIL}

# 1. Fail instead of silently baking the localhost fallbacks into a production image.
# 2. Record the API origin for the CSP (validated like normalizeApiOrigin in infra/headers.mjs).
# 3. Build (the workspace "prebuild" script copies the MediaPipe WASM runtime into public/).
# 4. Pre-compress text and WASM assets for nginx gzip_static.
RUN if [ -z "$MOVEGUARD_LANDING_URL" ] || [ -z "$MOVEGUARD_APP_URL" ]; then \
      echo "Build args MOVEGUARD_LANDING_URL and MOVEGUARD_APP_URL are required." >&2; exit 1; \
    fi \
 && node --input-type=module -e "import { normalizeApiOrigin } from './infra/headers.mjs'; const v = (process.env.VITE_API_BASE_URL || '').trim(); process.stdout.write(v ? normalizeApiOrigin(new URL(v).origin) : '');" > /tmp/api-origin \
 && npm run build -w @moveguard/app \
 && find apps/app/dist -type f -size +1k \
      \( -name '*.html' -o -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' -o -name '*.txt' -o -name '*.wasm' \) \
      -exec gzip -9 -k -n {} +

# ---------------------------------------------------------------------------------------- runtime
FROM ${NGINX_IMAGE} AS runtime
USER root
RUN rm -rf /usr/share/nginx/html/* && mkdir -p /etc/moveguard
COPY --from=build /src/apps/app/dist /usr/share/nginx/html
COPY --from=build /tmp/api-origin /etc/moveguard/api-origin
COPY infra/nginx/app.conf.template /etc/nginx/templates/default.conf.template
COPY infra/docker/api-origin.envsh /docker-entrypoint.d/05-moveguard-api-origin.envsh
RUN chmod 0755 /docker-entrypoint.d/05-moveguard-api-origin.envsh && chmod 0644 /etc/moveguard/api-origin
# The base image runs as the unprivileged nginx user (uid 101); static files stay root-owned, read-only.
USER 101

# Cloud Run injects PORT; 8080 is the local default. envsubst only touches the listed variables.
ENV PORT=8080 \
    NGINX_ENVSUBST_FILTER="^(PORT|API_ORIGIN)$"
EXPOSE 8080
