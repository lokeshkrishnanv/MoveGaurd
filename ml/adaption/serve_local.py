"""Serve the downloaded Adaption LoRA checkpoint as a minimal OpenAI-compatible endpoint on localhost.

Adaption does not host inference for AutoScientist checkpoints, so this is the smallest way to exercise the
real integration path on a laptop: /api/quality-model (ADAPTION_INFERENCE_URL=http://localhost:8765/v1) and
evaluate_adaption.py endpoint. For production use a proper server (e.g. vLLM with --enable-lora).

  ml/adaption/.venv/Scripts/python ml/adaption/serve_local.py --checkpoint <dir> [--base-model Qwen/Qwen3.5-2B]
  Requests: POST /v1/chat/completions with "Authorization: Bearer <ADAPTION_INFERENCE_KEY>" (the key is read from
  the environment or the secrets file; the server refuses to start without one). Binds to 127.0.0.1 only.
"""
from __future__ import annotations

import argparse
import hmac
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from uiprmd_adaption.secrets import load_secret  # noqa: E402

MAX_BODY = 16 * 1024


def make_server(backend, model_id: str, token: str, host: str = "127.0.0.1", port: int = 8765) -> ThreadingHTTPServer:
    lock = threading.Lock()  # one generation at a time (CPU)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):  # no request bodies or headers in logs
            return

        def _send(self, status: int, body: dict) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):  # noqa: N802
            if self.path.rstrip("/") != "/v1/chat/completions":
                return self._send(404, {"error": {"message": "not found"}})
            auth = self.headers.get("Authorization", "")
            if not hmac.compare_digest(auth.encode(), f"Bearer {token}".encode()):
                return self._send(401, {"error": {"message": "unauthorized"}})
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > MAX_BODY:
                return self._send(413 if length > MAX_BODY else 400, {"error": {"message": "bad body size"}})
            try:
                req = json.loads(self.rfile.read(length))
                messages = req["messages"]
                prompt = next(m["content"] for m in reversed(messages) if m.get("role") == "user")
                if req.get("model") != model_id or not isinstance(prompt, str) or len(prompt) > 4000:
                    raise ValueError
            except (ValueError, KeyError, TypeError, StopIteration):
                return self._send(400, {"error": {"message": "invalid request"}})
            with lock:
                text = backend.generate(prompt)
            return self._send(200, {
                "id": f"chatcmpl-local-{int(time.time() * 1000)}", "object": "chat.completion", "created": int(time.time()),
                "model": model_id,
                "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": text}}],
            })

    return ThreadingHTTPServer((host, port), Handler)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Local OpenAI-compatible server for the Adaption LoRA checkpoint")
    ap.add_argument("--checkpoint", type=Path, required=True)
    ap.add_argument("--base-model", default="Qwen/Qwen3.5-2B")
    ap.add_argument("--model-id", default="moveguard-quality")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--prompt-style", choices=("chat", "plain"), default="chat")
    args = ap.parse_args(argv)
    token = load_secret("ADAPTION_INFERENCE_KEY")
    if not token:
        raise SystemExit("Set ADAPTION_INFERENCE_KEY (env or D:\\MoveGuardData\\secrets\\moveguard.env) before serving")
    from evaluate_adaption import LocalBackend

    backend = LocalBackend(args.checkpoint, args.base_model, args.prompt_style)
    server = make_server(backend, args.model_id, token, port=args.port)
    print(f"serving {backend.name} as '{args.model_id}' on http://127.0.0.1:{args.port}/v1 (adapter: {backend.adapter_check})")
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
