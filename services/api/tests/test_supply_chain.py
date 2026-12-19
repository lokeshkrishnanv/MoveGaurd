"""The API image builds from the repository root and installs pinned versions only.

- Finding "unpinned-transitive-dependencies": the base image is an exact Python patch release, requirements.txt
  pins the top-level packages and constraints.txt every transitive runtime package for the Linux image.
- Gap "hosting-cloud-run": the Dockerfile used a BuildKit named context that Cloud Build never passed. It now
  builds from the repository root; every COPY source exists there and the Dockerfile-specific ignore file admits
  exactly those sources and no secrets.

The dependency closure is computed from the installed packages' metadata with environment markers evaluated for
the Linux image, so platform-specific packages of this machine do not count.
"""

from __future__ import annotations

import re
from importlib import metadata
from pathlib import Path

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

SERVICE = Path(__file__).resolve().parents[1]
REPO = SERVICE.parents[1]
LINUX = {
    "sys_platform": "linux",
    "platform_system": "Linux",
    "os_name": "posix",
    "platform_machine": "x86_64",
    "python_version": "3.13",
    "python_full_version": "3.13.3",
    "implementation_name": "cpython",
    "implementation_version": "3.13.3",
    "platform_python_implementation": "CPython",
    "platform_release": "",
    "platform_version": "",
}
NOT_INSTALLED_HERE = {"uvloop"}  # Linux-only (uvicorn[standard]); documented as unpinned in constraints.txt


def requirement_lines(name: str) -> list[str]:
    lines = [line.split("#", 1)[0].strip() for line in (SERVICE / name).read_text(encoding="utf-8").splitlines()]
    return [line for line in lines if line]


def linux_runtime_closure(roots: list[Requirement]) -> tuple[set[str], set[str]]:
    """(installed packages the image needs, packages it needs that are not installed here)."""
    found: set[str] = set()
    absent: set[str] = set()
    queue = [(canonicalize_name(r.name), frozenset(r.extras)) for r in roots]
    visited: set[tuple[str, frozenset[str]]] = set()
    while queue:
        name, extras = queue.pop()
        if (name, extras) in visited:
            continue
        visited.add((name, extras))
        try:
            requires = metadata.requires(name) or []
        except metadata.PackageNotFoundError:
            absent.add(name)
            continue
        found.add(name)
        for raw in requires:
            req = Requirement(raw)
            environments = [{**LINUX, "extra": e} for e in extras] or [{**LINUX, "extra": ""}]
            if req.marker is None or any(req.marker.evaluate(env) for env in environments):
                queue.append((canonicalize_name(req.name), frozenset(req.extras)))
    return found, absent


def exact_pins(lines: list[str]) -> dict[str, str]:
    pins: dict[str, str] = {}
    for line in lines:
        req = Requirement(line)
        specs = list(req.specifier)
        assert len(specs) == 1 and specs[0].operator == "==", f"not an exact pin: {line}"
        pins[canonicalize_name(req.name)] = specs[0].version
    return pins


def test_every_runtime_dependency_of_the_image_is_pinned():
    top = exact_pins(requirement_lines("requirements.txt"))
    constraints = exact_pins(requirement_lines("constraints.txt"))
    assert not set(top) & set(constraints), "a package is pinned twice"
    roots = [Requirement(line) for line in requirement_lines("requirements.txt")]
    needed, absent = linux_runtime_closure(roots)
    unpinned = sorted(needed - set(top) - set(constraints))
    assert unpinned == [], f"add to constraints.txt: {unpinned}"
    assert absent == NOT_INSTALLED_HERE
    assert all(name in (SERVICE / "constraints.txt").read_text(encoding="utf-8") for name in absent)
    # The pins are the versions the test suite runs with.
    for name, version in constraints.items():
        assert metadata.version(name) == version, name
    assert len(constraints) > 3 * len(top)


def test_the_image_uses_an_exact_python_release_and_the_constraints():
    dockerfile = (SERVICE / "Dockerfile").read_text(encoding="utf-8")
    assert re.search(r"^ARG PYTHON_IMAGE=python:3\.13\.\d+-slim-bookworm(@sha256:[0-9a-f]{64})?$", dockerfile, re.M)
    assert re.search(r"^FROM \$\{PYTHON_IMAGE\}$", dockerfile, re.M)
    assert re.search(r"^RUN pip install -r requirements\.txt -c constraints\.txt$", dockerfile, re.M)
    assert "--build-context" not in dockerfile and "--from=coredata" not in dockerfile


def test_the_image_builds_from_the_repository_root_with_only_what_it_copies():
    dockerfile = (SERVICE / "Dockerfile").read_text(encoding="utf-8")
    sources: list[str] = []
    for line in re.findall(r"^COPY (?!--)(.+)$", dockerfile, re.M):
        *srcs, _dest = line.split()
        sources.extend(srcs)
    assert sources == ["services/api/requirements.txt", "services/api/constraints.txt", "services/api/app", "packages/core/data"]
    for source in sources:
        assert (REPO / source).exists(), source

    ignore = [line.strip() for line in (SERVICE / "Dockerfile.dockerignore").read_text(encoding="utf-8").splitlines()]
    rules = [line for line in ignore if line and not line.startswith("#")]
    assert rules[0] == "*"
    assert sorted(line[1:] for line in rules if line.startswith("!")) == sorted(sources)
    for secret in ("**/.env", "**/.env.*", "**/*.pem", "**/*.key", "**/serviceAccount*.json"):
        assert secret in rules[rules.index("!packages/core/data") :], secret
    assert not (SERVICE / ".dockerignore").exists()  # a services/api context is no longer used

    scripts = REPO / "infra" / "cloudrun"
    assert 'API_BUILD_CONTEXT="${API_BUILD_CONTEXT:-.}"' in (scripts / "deploy.sh").read_text(encoding="utf-8")
    assert "Get-Setting 'API_BUILD_CONTEXT' '.'" in (scripts / "deploy.ps1").read_text(encoding="utf-8")
