# MoveGuard landing site: Vite build on Node, static files served by unprivileged nginx.
#
# Build with the repository root as the context:
#   docker build -f infra/landing.Dockerfile \
#     --build-arg MOVEGUARD_LANDING_URL=https://www.example.com \
#     --build-arg MOVEGUARD_APP_URL=https://app.example.com \
#     -t moveguard-landing .
#   docker run --rm -p 8080:8080 moveguard-landing        # then open http://localhost:8080
#
# Every build argument is PUBLIC: it is compiled into the JavaScript bundle. Never pass secrets.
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

COPY . .

ARG MOVEGUARD_LANDING_URL
ARG MOVEGUARD_APP_URL
ARG VITE_SUPPORT_EMAIL=
ENV MOVEGUARD_LANDING_URL=${MOVEGUARD_LANDING_URL} \
    MOVEGUARD_APP_URL=${MOVEGUARD_APP_URL} \
    VITE_SUPPORT_EMAIL=${VITE_SUPPORT_EMAIL}

# Fail instead of silently baking the localhost fallbacks into a production image. Then build and
# pre-compress text assets for nginx gzip_static.
RUN if [ -z "$MOVEGUARD_LANDING_URL" ] || [ -z "$MOVEGUARD_APP_URL" ]; then \
      echo "Build args MOVEGUARD_LANDING_URL and MOVEGUARD_APP_URL are required." >&2; exit 1; \
    fi \
 && npm run build -w @moveguard/landing \
 && find apps/landing/dist -type f -size +1k \
      \( -name '*.html' -o -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' -o -name '*.txt' -o -name '*.wasm' \) \
      -exec gzip -9 -k -n {} +

# ---------------------------------------------------------------------------------------- runtime
FROM ${NGINX_IMAGE} AS runtime
USER root
RUN rm -rf /usr/share/nginx/html/*
COPY --from=build /src/apps/landing/dist /usr/share/nginx/html
COPY infra/nginx/landing.conf.template /etc/nginx/templates/default.conf.template
# The base image runs as the unprivileged nginx user (uid 101); static files stay root-owned, read-only.
USER 101

# Cloud Run injects PORT; 8080 is the local default. envsubst only touches the listed variables.
ENV PORT=8080 \
    NGINX_ENVSUBST_FILTER="^PORT$"
EXPOSE 8080
