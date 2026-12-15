# syntax=docker/dockerfile:1.7
# MoveGuard API container (Cloud Run friendly). Build context: services/api. The shared JSON data from
# packages/core/data is passed as a BuildKit named context, so nothing else from the repository enters the image:
#
#   docker build --build-context coredata=packages/core/data -t moveguard-api services/api
#
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    CORE_DATA_DIR=/srv/core-data \
    ENVIRONMENT=production \
    PORT=8080

WORKDIR /srv/api

COPY requirements.txt ./requirements.txt
RUN pip install -r requirements.txt

COPY app ./app
COPY --from=coredata . /srv/core-data

RUN useradd --system --uid 10001 --no-create-home moveguard
USER moveguard

EXPOSE 8080

# GET /v1/health needs no auth and is never rate limited. (Cloud Run configures its own probes; this is for
# docker/compose.)
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8080') + '/v1/health', timeout=2)" || exit 1

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --no-server-header"]
