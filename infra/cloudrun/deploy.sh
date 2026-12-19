#!/usr/bin/env bash
# MoveGuard on Google Cloud Run: one-time project setup, image builds (Cloud Build -> Artifact
# Registry), deployment of the three services (landing, app, api) and uptime checks.
#
# This is a documented reference script. It is not run by the repository's tests. Read
# docs/DEPLOYMENT.md first, review every value, and run the steps one at a time:
#
#   export PROJECT_ID=my-project REGION=europe-west1
#   ./infra/cloudrun/deploy.sh setup     # APIs, Artifact Registry, service accounts, IAM, secrets
#   ./infra/cloudrun/deploy.sh build     # build and push the landing, app and api images
#   ./infra/cloudrun/deploy.sh deploy    # deploy api, then app and landing
#   ./infra/cloudrun/deploy.sh monitor   # uptime checks (alert policies: docs/DEPLOYMENT.md)
#   ./infra/cloudrun/deploy.sh all       # build + deploy
#
# `deploy` first checks that the live Cloud Firestore rules equal firebase/firestore.rules
# (infra/cloudrun/check-firestore-rules.mjs, needs node) and stops when they do not.
#
# Configuration (environment variables):
#   PROJECT_ID              Google Cloud / Firebase project id (required)
#   REGION                  Cloud Run, Artifact Registry region (default europe-west1)
#   REPOSITORY              Artifact Registry repository (default moveguard)
#   TAG                     image tag (default: git short SHA, else a UTC timestamp)
#   LANDING_URL, APP_URL, API_URL
#                           public URLs; default to the services' deterministic run.app URLs. Set
#                           them to your custom domains once mapped. The static images bake these
#                           in at build time, so rebuild after changing them.
#   FIREBASE_API_KEY, FIREBASE_APP_ID
#                           Firebase web app config (public; Project settings > Your apps)
#   FIREBASE_AUTH_DOMAIN    default PROJECT_ID.firebaseapp.com
#   FIREBASE_PROJECT_ID     default PROJECT_ID
#   SUPPORT_EMAIL           optional genuine support address shown in the UI
#   ALLOWED_ORIGINS         API CORS allow-list, required by deploy: the exact origin(s) of the web
#                           app that calls the API, comma-separated (for example
#                           https://moveguard-app.vercel.app). No default, so the API never trusts an
#                           origin nobody chose.
#   API_BEHIND_LOAD_BALANCER
#                           true when an external Application Load Balancer (serverless NEG) fronts
#                           the API (docs/DEPLOYMENT.md section 6). The API then accepts traffic only
#                           through the load balancer (ingress internal-and-cloud-load-balancing) and
#                           trusts two X-Forwarded-For hops; API_URL must be the load balancer's URL.
#                           Default false: browsers call the API's own URL (ingress all, one hop).
#   API_ENV_FILE            optional YAML with extra non-secret API settings
#                           (see infra/cloudrun/api.env.example.yaml)
#   API_BUILD_CONTEXT       Docker context for services/api/Dockerfile (default ., the repository
#                           root: the image needs packages/core/data; services/api/Dockerfile.dockerignore
#                           admits only the files it copies)
#   API_MIN_INSTANCES, API_MAX_INSTANCES, WEB_MAX_INSTANCES
#   GEMINI_API_KEY, ELEVENLABS_API_KEY
#                           read only by `setup` to add secret versions; never printed
set -euo pipefail

die() { echo "deploy: $*" >&2; exit 1; }
log() { echo "==> $*"; }

command -v gcloud >/dev/null 2>&1 || die "gcloud CLI not found (https://cloud.google.com/sdk/docs/install)"
: "${PROJECT_ID:?Set PROJECT_ID}"

# Run from the repository root so build contexts and config paths resolve.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

REGION="${REGION:-europe-west1}"
REPOSITORY="${REPOSITORY:-moveguard}"
REGISTRY="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPOSITORY}"
TAG="${TAG:-$(git rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}"
API_BUILD_CONTEXT="${API_BUILD_CONTEXT:-.}"
case "${API_BEHIND_LOAD_BALANCER:-false}" in
  true | 1 | yes) API_BEHIND_LOAD_BALANCER=true ;;
  false | 0 | no | "") API_BEHIND_LOAD_BALANCER=false ;;
  *) die "API_BEHIND_LOAD_BALANCER must be true or false" ;;
esac
FIREBASE_PROJECT_ID="${FIREBASE_PROJECT_ID:-$PROJECT_ID}"
FIREBASE_AUTH_DOMAIN="${FIREBASE_AUTH_DOMAIN:-${FIREBASE_PROJECT_ID}.firebaseapp.com}"

SVC_LANDING=moveguard-landing
SVC_APP=moveguard-app
SVC_API=moveguard-api
SA_API="moveguard-api@${PROJECT_ID}.iam.gserviceaccount.com"
SA_WEB="moveguard-web@${PROJECT_ID}.iam.gserviceaccount.com"
SECRETS=(GEMINI_API_KEY ELEVENLABS_API_KEY)
# Custom role for the API identity: read Firebase Auth users (ID token revocation checks) and delete them
# (DELETE /v1/me). Nothing that can set custom claims or change sign-in settings.
API_AUTH_ROLE=moveguardApiAuthUsers
API_AUTH_PERMISSIONS=firebaseauth.users.get,firebaseauth.users.delete
# API settings that cmd_deploy writes itself (API_ENV_FILE must not repeat them), and emulator switches
# that must never reach production (FIREBASE_AUTH_EMULATOR_HOST turns off token signature checks).
MANAGED_API_KEYS='^[[:space:]]*(ENVIRONMENT|FIREBASE_PROJECT_ID|ALLOWED_ORIGINS|TRUSTED_PROXY_HOPS|[A-Z_]*_EMULATOR_HOST)[[:space:]]*:'

ENV_FILE=""
cleanup() { if [ -n "$ENV_FILE" ]; then rm -f "$ENV_FILE"; fi; }
trap cleanup EXIT

# ---------------------------------------------------------------------------------------- helpers

resolve_urls() {
  local number
  if [ "$API_BEHIND_LOAD_BALANCER" = true ] && [ -z "${API_URL:-}" ]; then
    die "API_BEHIND_LOAD_BALANCER=true needs API_URL (the load balancer's https URL): the API's run.app URL refuses direct requests"
  fi
  number="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
  # Deterministic Cloud Run URLs: https://SERVICE-PROJECT_NUMBER.REGION.run.app
  LANDING_URL="${LANDING_URL:-https://${SVC_LANDING}-${number}.${REGION}.run.app}"
  APP_URL="${APP_URL:-https://${SVC_APP}-${number}.${REGION}.run.app}"
  API_URL="${API_URL:-https://${SVC_API}-${number}.${REGION}.run.app}"
  LANDING_URL="${LANDING_URL%/}"
  APP_URL="${APP_URL%/}"
  API_URL="${API_URL%/}"
  log "landing=${LANDING_URL} app=${APP_URL} api=${API_URL}"
}

ensure_service_account() {
  local name="$1" display="$2"
  gcloud iam service-accounts describe "${name}@${PROJECT_ID}.iam.gserviceaccount.com" \
    --project "$PROJECT_ID" >/dev/null 2>&1 \
    || gcloud iam service-accounts create "$name" --display-name "$display" --project "$PROJECT_ID"
}

ensure_secret() {
  local name="$1"
  local value="${!name:-}"
  gcloud secrets describe "$name" --project "$PROJECT_ID" >/dev/null 2>&1 \
    || gcloud secrets create "$name" --replication-policy automatic --project "$PROJECT_ID"
  if [ -n "$value" ]; then
    printf '%s' "$value" | gcloud secrets versions add "$name" --data-file=- --project "$PROJECT_ID" >/dev/null
    log "  ${name}: added a new version"
  else
    log "  ${name}: no value in the environment (feature stays off until a version is added)"
  fi
  # Only the API runtime identity can read the secret.
  gcloud secrets add-iam-policy-binding "$name" --project "$PROJECT_ID" \
    --member "serviceAccount:${SA_API}" --role roles/secretmanager.secretAccessor >/dev/null
}

# Newest ENABLED version number of a secret, or nothing when it has none.
secret_version() {
  local name
  name="$(gcloud secrets versions list "$1" --project "$PROJECT_ID" --filter='state=ENABLED' \
    --sort-by='~createTime' --limit=1 --format='value(name)' 2>/dev/null)" || return 0
  printf '%s' "${name##*/}"
}

# YAML single-quoted scalar.
yq() { printf "'%s'" "${1//\'/\'\'}"; }

# The live Cloud Firestore rules must be exactly firebase/firestore.rules (deny all client access)
# before the API goes live: a database left with console defaults (test mode) is open to anyone.
check_firestore_rules() {
  command -v node >/dev/null 2>&1 \
    || die "node not found: it is needed to compare the live Firestore rules with firebase/firestore.rules"
  log "Checking that the live Firestore rules of ${FIREBASE_PROJECT_ID} match firebase/firestore.rules"
  local token
  token="$(gcloud auth print-access-token)" || die "gcloud auth print-access-token failed"
  GOOGLE_OAUTH_ACCESS_TOKEN="$token" node infra/cloudrun/check-firestore-rules.mjs "$FIREBASE_PROJECT_ID" \
    || die "Not deploying: deploy the repository's Firestore rules first (docs/DEPLOYMENT.md)."
}

submit_build() {
  local name="$1" dockerfile="$2" context="$3"
  local pairs=("_IMAGE=${REGISTRY}/${name}:${TAG}" "_DOCKERFILE=${dockerfile}" "_CONTEXT=${context}")
  if [ "$name" != api ]; then
    pairs+=(
      "_MOVEGUARD_LANDING_URL=${LANDING_URL}"
      "_MOVEGUARD_APP_URL=${APP_URL}"
      "_VITE_SUPPORT_EMAIL=${SUPPORT_EMAIL:-}"
    )
  fi
  if [ "$name" = app ]; then
    pairs+=(
      "_VITE_API_BASE_URL=${API_URL}"
      "_VITE_FIREBASE_API_KEY=${FIREBASE_API_KEY:-}"
      "_VITE_FIREBASE_AUTH_DOMAIN=${FIREBASE_AUTH_DOMAIN}"
      "_VITE_FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID}"
      "_VITE_FIREBASE_APP_ID=${FIREBASE_APP_ID:-}"
      "_VITE_ENABLE_LOCAL_DEVICE_MODE=false"
    )
  fi
  # Substitutions are comma-separated, so no value may contain a comma.
  local pair
  for pair in "${pairs[@]}"; do
    case "${pair#*=}" in *,*) die "${pair%%=*} must not contain a comma" ;; esac
  done
  log "Building ${REGISTRY}/${name}:${TAG} (${dockerfile}, context ${context})"
  gcloud builds submit . --project "$PROJECT_ID" \
    --config infra/cloudrun/cloudbuild.yaml \
    --ignore-file infra/cloudrun/source.gcloudignore \
    --substitutions "$(IFS=,; echo "${pairs[*]}")"
}

# ---------------------------------------------------------------------------------------- steps

cmd_setup() {
  log "Enabling APIs"
  gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
    secretmanager.googleapis.com firestore.googleapis.com firebaserules.googleapis.com iam.googleapis.com \
    identitytoolkit.googleapis.com monitoring.googleapis.com logging.googleapis.com --project "$PROJECT_ID"

  log "Artifact Registry repository ${REPOSITORY} (${REGION})"
  gcloud artifacts repositories describe "$REPOSITORY" --location "$REGION" --project "$PROJECT_ID" >/dev/null 2>&1 \
    || gcloud artifacts repositories create "$REPOSITORY" --repository-format docker --location "$REGION" \
      --description "MoveGuard container images" --project "$PROJECT_ID"

  log "Runtime service accounts (never the default compute account, which has broad roles)"
  ensure_service_account moveguard-api "MoveGuard API runtime"
  ensure_service_account moveguard-web "MoveGuard static sites runtime (no roles)"

  log "Least-privilege roles for the API identity"
  # Firestore read/write: the API is the only writer (clients are denied by firestore.rules).
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${SA_API}" \
    --role roles/datastore.user --condition None >/dev/null
  # Firebase Authentication: only read users (revocation checks when verifying ID tokens) and delete them
  # (DELETE /v1/me). Not roles/firebaseauth.admin: with it, anyone who took over the API runtime could give
  # an account the verified-clinician claims or change the sign-in settings. Claims are set by an operator
  # with their own credentials (services/api/scripts/set_clinician_claims.py).
  if gcloud iam roles describe "$API_AUTH_ROLE" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud iam roles update "$API_AUTH_ROLE" --project "$PROJECT_ID" --permissions "$API_AUTH_PERMISSIONS" --quiet >/dev/null
  else
    gcloud iam roles create "$API_AUTH_ROLE" --project "$PROJECT_ID" --stage GA \
      --title "MoveGuard API: Firebase Auth users read and delete" --permissions "$API_AUTH_PERMISSIONS" >/dev/null
  fi
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${SA_API}" \
    --role "projects/${PROJECT_ID}/roles/${API_AUTH_ROLE}" --condition None >/dev/null
  # Earlier versions of this script granted the broad admin role; take it away.
  gcloud projects remove-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${SA_API}" \
    --role roles/firebaseauth.admin --condition None >/dev/null 2>&1 || true

  log "Secret Manager secrets"
  local s
  for s in "${SECRETS[@]}"; do ensure_secret "$s"; done
  log "Setup done. Create the (default) Firestore database in production mode (deny all), then deploy"
  log "the repository's rules and indexes (deploy refuses to continue until the live rules match):"
  log "  npx firebase-tools deploy --only firestore:rules,firestore:indexes --config firebase/firebase.json --project ${FIREBASE_PROJECT_ID}"
}

cmd_build() {
  resolve_urls
  if [ -z "${FIREBASE_API_KEY:-}" ] || [ -z "${FIREBASE_APP_ID:-}" ]; then
    log "WARNING: FIREBASE_API_KEY / FIREBASE_APP_ID are not set. The app will show its setup screen."
  fi
  submit_build landing infra/landing.Dockerfile .
  submit_build app infra/app.Dockerfile .
  # The API image copies services/api and packages/core/data, so its context is the repository root.
  submit_build api services/api/Dockerfile "$API_BUILD_CONTEXT"
}

cmd_deploy() {
  [ -n "${ALLOWED_ORIGINS:-}" ] \
    || die "Set ALLOWED_ORIGINS to the exact origin(s) of the web app that calls the API (for example https://moveguard-app.vercel.app)"
  resolve_urls
  check_firestore_rules

  # Behind the load balancer the API must not be reachable directly: with two trusted hops, a direct
  # caller could otherwise prepend an X-Forwarded-For entry of its choice and pick its rate-limit key.
  local ingress=all hops=1
  if [ "$API_BEHIND_LOAD_BALANCER" = true ]; then
    ingress=internal-and-cloud-load-balancing
    hops=2
  fi

  ENV_FILE="$(mktemp)"
  {
    echo "ENVIRONMENT: $(yq production)"
    echo "FIREBASE_PROJECT_ID: $(yq "$FIREBASE_PROJECT_ID")"
    echo "ALLOWED_ORIGINS: $(yq "$ALLOWED_ORIGINS")"
    echo "TRUSTED_PROXY_HOPS: $(yq "$hops")"
    if [ -n "${API_ENV_FILE:-}" ]; then
      [ -f "$API_ENV_FILE" ] || die "API_ENV_FILE not found: ${API_ENV_FILE}"
      # Settings this script manages, and emulator variables that must never reach production.
      if grep -Eiq "$MANAGED_API_KEYS" "$API_ENV_FILE"; then
        die "API_ENV_FILE must not set ENVIRONMENT, FIREBASE_PROJECT_ID, ALLOWED_ORIGINS, TRUSTED_PROXY_HOPS or *_EMULATOR_HOST"
      fi
      grep -Ev '^[[:space:]]*(#|$)' "$API_ENV_FILE" || true
    fi
  } >"$ENV_FILE"

  # Pin secret versions so every instance of a revision sees the same value; rotate by adding a
  # version and redeploying. Secrets without an enabled version are left out (feature disabled).
  local secret_args=() pinned=() s v
  for s in "${SECRETS[@]}"; do
    v="$(secret_version "$s")"
    if [ -n "$v" ]; then pinned+=("${s}=${s}:${v}"); fi
  done
  if [ "${#pinned[@]}" -gt 0 ]; then
    secret_args=(--set-secrets "$(IFS=,; echo "${pinned[*]}")")
  else
    secret_args=(--clear-secrets)
  fi

  log "Deploying ${SVC_API}"
  gcloud run deploy "$SVC_API" --project "$PROJECT_ID" --region "$REGION" \
    --image "${REGISTRY}/api:${TAG}" \
    --service-account "$SA_API" \
    --port 8080 --cpu 1 --memory 1Gi --concurrency 20 --timeout 60 --cpu-boost \
    --min-instances "${API_MIN_INSTANCES:-0}" --max-instances "${API_MAX_INSTANCES:-10}" \
    --ingress "$ingress" --allow-unauthenticated \
    --env-vars-file "$ENV_FILE" \
    "${secret_args[@]}"
  # --allow-unauthenticated: browsers call the API directly with Firebase ID tokens, which the API
  # verifies on every request. Cloud Run IAM authentication cannot be used from a browser.

  local svc image
  for svc in app landing; do
    if [ "$svc" = app ]; then image="${REGISTRY}/app:${TAG}"; else image="${REGISTRY}/landing:${TAG}"; fi
    log "Deploying moveguard-${svc}"
    gcloud run deploy "moveguard-${svc}" --project "$PROJECT_ID" --region "$REGION" \
      --image "$image" \
      --service-account "$SA_WEB" \
      --port 8080 --cpu 1 --memory 256Mi --concurrency 200 --timeout 30 \
      --min-instances 0 --max-instances "${WEB_MAX_INSTANCES:-5}" \
      --ingress all --allow-unauthenticated
  done

  log "Deployed. Check: curl -fsS ${API_URL}/v1/health && curl -sI ${APP_URL}/ | grep -i content-security-policy"
}

cmd_monitor() {
  resolve_urls
  # Run once: each call creates new checks. Verify the flags with
  # `gcloud monitoring uptime create --help` for your gcloud version.
  local name url host path
  for name in api app landing; do
    case "$name" in
      api) url="$API_URL"; path=/v1/health ;;
      app) url="$APP_URL"; path=/ ;;
      landing) url="$LANDING_URL"; path=/ ;;
    esac
    host="${url#https://}"
    host="${host%%/*}"
    log "Uptime check moveguard-${name} -> https://${host}${path}"
    gcloud monitoring uptime create "moveguard-${name}" --project "$PROJECT_ID" \
      --resource-type uptime-url --resource-labels "host=${host},project_id=${PROJECT_ID}" \
      --protocol https --path "$path" --period 5 --timeout 10
  done
  log "Now create alert policies and notification channels as described in docs/DEPLOYMENT.md."
}

case "${1:-}" in
  setup) cmd_setup ;;
  build) cmd_build ;;
  deploy) cmd_deploy ;;
  monitor) cmd_monitor ;;
  all) cmd_build; cmd_deploy ;;
  *) die "usage: $0 setup|build|deploy|monitor|all" ;;
esac
