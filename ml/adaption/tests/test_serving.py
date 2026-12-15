"""The local OpenAI-compatible server: auth, validation and response shape (fake backend, no model download)."""
from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request

import pytest

from serve_local import make_server
from uiprmd_adaption.render import parse_response


class FakeBackend:
    def __init__(self):
        self.prompts = []

    def generate(self, prompt: str) -> str:
        self.prompts.append(prompt)
        return '{"exercise": "m01 deep squat", "form": "incorrect"}'


@pytest.fixture()
def server():
    backend = FakeBackend()
    srv = make_server(backend, "moveguard-quality", "secret-token", port=0)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield srv, backend
    srv.shutdown()
    srv.server_close()


def _post(srv, body, token="secret-token", path="/v1/chat/completions"):
    req = urllib.request.Request(f"http://127.0.0.1:{srv.server_address[1]}{path}", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_chat_completion_shape_matches_what_the_function_parses(server):
    srv, backend = server
    status, body = _post(srv, {"model": "moveguard-quality", "messages": [{"role": "user", "content": "features..."}]})
    assert status == 200
    assert parse_response(body["choices"][0]["message"]["content"]) == {"exercise": "m01 deep squat", "form": "incorrect"}
    assert backend.prompts == ["features..."]


def test_rejects_bad_token_wrong_model_and_unknown_path(server):
    srv, _ = server
    ok_body = {"model": "moveguard-quality", "messages": [{"role": "user", "content": "x"}]}
    assert _post(srv, ok_body, token="nope")[0] == 401
    assert _post(srv, {**ok_body, "model": "other"})[0] == 400
    assert _post(srv, {"model": "moveguard-quality", "messages": []})[0] == 400
    assert _post(srv, ok_body, path="/v1/other")[0] == 404
