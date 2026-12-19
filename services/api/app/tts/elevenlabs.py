"""ElevenLabs text-to-speech proxy (server side only; the browser never sees the key).

Only catalogued cue ids (`cues.json`) and allow-listed voices (`ELEVENLABS_VOICES`) are synthesised, so the key
cannot be abused to speak arbitrary text. Results are cached in-process (LRU keyed by voice, cue and model; cue
texts never change at runtime). Upstream failures become `503 service_unavailable` without the upstream body;
only status, error code and upstream request id are logged.
"""

from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from typing import Any

import httpx

from app.config import Settings
from app.core_data import CoreData
from app.errors import NotConfigured, ServiceUnavailable, ValidationFailed

log = logging.getLogger("moveguard.tts")


class TtsService:
    def __init__(self, settings: Settings, core_data: CoreData, transport: httpx.BaseTransport | None = None) -> None:
        self._settings = settings
        self._core_data = core_data
        self._transport = transport
        self._client: httpx.Client | None = None
        self._cache: OrderedDict[tuple[str, str, str], bytes] = OrderedDict()
        self._lock = threading.Lock()

    @property
    def configured(self) -> bool:
        return self._settings.tts_configured

    @property
    def provider(self) -> str | None:
        return "elevenlabs" if self.configured else None

    def voices(self) -> list[dict[str, str]]:
        if not self.configured:
            return []
        return [{"id": v.id, "label": v.label} for v in self._settings.elevenlabs_voices]

    def _http(self) -> httpx.Client:
        with self._lock:
            if self._client is None:
                self._client = httpx.Client(
                    base_url=self._settings.elevenlabs_base_url,
                    timeout=httpx.Timeout(self._settings.elevenlabs_timeout_s, connect=3.0),
                    transport=self._transport,
                    follow_redirects=False,
                )
            return self._client

    def synthesize(self, cue_id: str, voice_id: str) -> bytes:
        if not self.configured:
            raise NotConfigured("Voice output is not configured on this server.")
        if voice_id not in {v.id for v in self._settings.elevenlabs_voices}:
            raise ValidationFailed.at("voiceId", "Unknown voice.")
        cue = self._core_data.cues().get(cue_id)
        if cue is None:
            raise ValidationFailed.at("cueId", "Unknown cue.")
        if cue.get("pack") is False:
            # Device-voice-only cue (cues.json "pack": false): never synthesised, so it cannot spend credits.
            raise ValidationFailed.at("cueId", "This cue is spoken with the device voice.")
        model_id = self._settings.elevenlabs_model_id
        key = (voice_id, cue_id, model_id)
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
                return cached
        audio = self._request(voice_id, str(cue["text"]), model_id)
        if self._settings.tts_cache_entries > 0:
            with self._lock:
                self._cache[key] = audio
                self._cache.move_to_end(key)
                while len(self._cache) > self._settings.tts_cache_entries:
                    self._cache.popitem(last=False)
        return audio

    def _request(self, voice_id: str, text: str, model_id: str) -> bytes:
        api_key = self._settings.elevenlabs_api_key
        assert api_key is not None  # guaranteed by `configured`
        try:
            response = self._http().post(
                f"/v1/text-to-speech/{voice_id}",
                params={"output_format": self._settings.elevenlabs_output_format},
                headers={"xi-api-key": api_key.get_secret_value(), "accept": "audio/mpeg"},
                json={"text": text, "model_id": model_id},
            )
        except httpx.HTTPError as exc:
            log.warning("tts_upstream_error", extra={"event": "tts_upstream_error", "error": type(exc).__name__})
            raise ServiceUnavailable("Voice output is temporarily unavailable.") from None
        content_type = response.headers.get("content-type", "")
        if response.status_code != 200 or not content_type.startswith("audio/") or not response.content:
            extra: dict[str, Any] = {"event": "tts_upstream_error", "upstreamStatus": response.status_code}
            if content_type.startswith("application/json"):
                try:
                    detail = response.json().get("detail")
                except ValueError:
                    detail = None
                if isinstance(detail, dict):
                    code, request_id = detail.get("code"), detail.get("request_id")
                    if isinstance(code, str):
                        extra["upstreamCode"] = code[:64]
                    if isinstance(request_id, str):
                        extra["upstreamRequestId"] = request_id[:64]
            log.warning("tts_upstream_error", extra=extra)
            raise ServiceUnavailable("Voice output is temporarily unavailable.")
        return response.content

    def close(self) -> None:
        with self._lock:
            if self._client is not None:
                self._client.close()
                self._client = None
