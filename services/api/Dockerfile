# syntax=docker/dockerfile:1.7
# MoveGuard API container (Cloud Run friendly). Build context: the repository root, because the image needs the
# shared JSON data in packages/core/data. services/api/Dockerfile.dockerignore (which BuildKit reads instead of the
# root .dockerignore for this Dockerfile) lets only the files copied below into the build:
#
#   docker build -f services/api/Dockerfile -t moveguard-api .
#
# Python is an exact patch release: the one the test suite runs on. Update it deliberately; for byte-for-byte
# reproducible builds also pin its digest (docker buildx imagetools inspect <image>), as <image>@sha256:<digest>.
ARG PYTHON_IMAGE=python:3.13.3-slim-bookworm
FROM ${PYTHON_IMAGE}

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    CORE_DATA_DIR=/srv/core-data \
    ENVIRONMENT=production \
    PORT=8080

WORKDIR /srv/api

# requirements.txt pins the top-level packages and constraints.txt every transitive runtime package, so a build
# installs the versions the test suite ran with rather than whatever the package index serves that day.
COPY services/api/requirements.txt services/api/constraints.txt ./
RUN pip install -r requirements.txt -c constraints.txt

COPY services/api/app ./app
COPY packages/core/data /srv/core-data

RUN useradd --system --uid 10001 --no-create-home moveguard
USER moveguard

EXPOSE 8080

# GET /v1/health needs no auth and is never rate limited. (Cloud Run configures its own probes; this is for
# docker/compose.)
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8080') + '/v1/health', timeout=2)" || exit 1

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --no-server-header"]
