"""Gemini client for grounded explanations (google-genai 3.9, server side only).

Only derived facts are sent (assessment type, produced tags with sides, measured values). Never identity data.
Prompts and outputs are never logged. Every failure (network, timeout, quota, blocked, truncated, invalid JSON)
returns None so the caller falls back to the template explanation; accepted outputs are still validated by
`app.explain.validator` before use.
"""

from __future__ import annotations

import json
import logging
import threading
from typing import Any, Literal, Protocol

from pydantic import BaseModel, Field

from app.config import Settings

log = logging.getLogger("moveguard.gemini")

SYSTEM_INSTRUCTION = """You explain the result of a movement screening to the person who performed it.
Use ONLY the facts in the user message: the assessment type, the listed movement tags (with sides) and the listed measurements.
Rules:
- Mention only the listed tags, with the same side. Never add other findings or body parts.
- Any number you write must be one of the listed measurement values (you may round it). Write no other numbers, percentages, probabilities or scores.
- This is a screening indicator, not a diagnosis. Never diagnose, never name injuries or medical conditions, never promise outcomes, never suggest treatment.
- Do not name specific exercises. The app adds a routine from its own vetted library.
- If painReported is true, the first next step must advise seeing a qualified healthcare professional, such as a physiotherapist or doctor, before exercising.
- Calm, plain language. summary: at most 3 sentences. observations: one per tag, at most 2 sentences each. nextSteps: 2 to 4 short items.
Return JSON only."""


class GeminiObservation(BaseModel):
    tagId: str = Field(max_length=40)  # noqa: N815 - wire name
    side: Literal["left", "right"] | None = None
    text: str = Field(max_length=280)


class GeminiExplanation(BaseModel):
    summary: str = Field(max_length=600)
    observations: list[GeminiObservation] = Field(max_length=6)
    nextSteps: list[str] = Field(max_length=4)  # noqa: N815 - wire name


class ExplanationGenerator(Protocol):
    def generate(self, facts: dict[str, Any]) -> dict[str, Any] | None: ...

    def close(self) -> None: ...


class GeminiClient:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: Any = None
        self._lock = threading.Lock()

    def _get_client(self) -> Any:
        with self._lock:
            if self._client is None:
                from google import genai
                from google.genai import types

                key = self._settings.gemini_api_key
                self._client = genai.Client(
                    api_key=key.get_secret_value() if key else None,
                    http_options=types.HttpOptions(timeout=self._settings.gemini_timeout_ms),
                )
            return self._client

    def generate(self, facts: dict[str, Any]) -> dict[str, Any] | None:
        from google.genai import errors, types

        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=GeminiExplanation,
            max_output_tokens=1024,
            thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW),
        )
        try:
            response = self._get_client().models.generate_content(
                model=self._settings.gemini_model, contents=json.dumps(facts, separators=(",", ":")), config=config
            )
        except errors.APIError as exc:
            log.warning(
                "gemini_failed",
                extra={"event": "explanation", "provider": "gemini", "outcome": "error", "upstreamStatus": exc.code},
            )
            return None
        except Exception as exc:  # noqa: BLE001 - transport errors/timeouts surface as httpx exceptions
            log.warning(
                "gemini_failed",
                extra={"event": "explanation", "provider": "gemini", "outcome": "error", "error": type(exc).__name__},
            )
            return None
        candidates = getattr(response, "candidates", None) or []
        finish = getattr(candidates[0], "finish_reason", None) if candidates else None
        if finish is not None and finish != types.FinishReason.STOP:
            log.info(
                "gemini_incomplete",
                extra={"event": "explanation", "provider": "gemini", "outcome": "incomplete", "reason": str(finish)},
            )
            return None
        parsed = getattr(response, "parsed", None)
        if not isinstance(parsed, GeminiExplanation):
            log.info("gemini_unparsed", extra={"event": "explanation", "provider": "gemini", "outcome": "unparsed"})
            return None
        return parsed.model_dump(exclude_none=True)

    def close(self) -> None:
        with self._lock:
            if self._client is not None:
                try:
                    self._client.close()
                finally:
                    self._client = None
