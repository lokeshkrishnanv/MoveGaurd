"""Safety: path-traversal-safe ZIP extraction, safe tar extraction, secrets never echoed."""
from __future__ import annotations

import io
import tarfile
import zipfile
from pathlib import Path

import pytest

import extract_ui_prmd as ex
from uiprmd_adaption.adaption_client import safe_extract_tgz
from uiprmd_adaption.secrets import describe_secrets, load_secret, parse_env_file

GOOD = "Segmented Movements/Vicon/Angles/m01_s01_e01_angles.txt"


@pytest.mark.parametrize("name", [
    "../Segmented Movements/Vicon/Angles/m01_s01_e01_angles.txt",
    "/Segmented Movements/Vicon/Angles/m01_s01_e01_angles.txt",
    "C:/Segmented Movements/Vicon/Angles/m01_s01_e01_angles.txt",
    "Segmented Movements\\Vicon\\Angles\\m01_s01_e01_angles.txt",
    "Segmented Movements/Vicon/Angles/../../../evil.txt",
    "Segmented Movements/Kinect/Angles/m01_s01_e01_angles.txt",  # not needed -> not allow-listed
    "Segmented Movements/Vicon/Angles/m11_s01_e01_angles.txt",
])
def test_safe_target_rejects_unsafe_or_unneeded_members(tmp_path, name):
    assert ex.safe_target(tmp_path, name) is None


def test_safe_target_accepts_allow_listed_member(tmp_path):
    target = ex.safe_target(tmp_path, GOOD)
    assert target is not None and tmp_path.resolve() in target.parents


def test_extract_writes_only_allow_listed_members(tmp_path):
    raw = tmp_path / "raw"
    raw.mkdir()
    for archive in ex.ARCHIVES:
        with zipfile.ZipFile(raw / archive, "w") as zf:
            zf.writestr(GOOD if archive.startswith("Segmented") else "Incorrect " + GOOD.replace("angles.txt", "angles_inc.txt"), "1,2,3\n")
            zf.writestr("../escape.txt", "x")
            zf.writestr("README.md", "x")
    counts = ex.extract(raw, tmp_path / "out")
    assert counts["extracted"] == 2 and counts["skipped_not_allowed"] == 4
    assert not (tmp_path / "escape.txt").exists()
    assert (tmp_path / "out" / GOOD).read_text() == "1,2,3\n"


def test_safe_extract_tgz_blocks_traversal(tmp_path):
    archive = tmp_path / "ckpt.tgz"
    with tarfile.open(archive, "w:gz") as tf:
        for name, data in (("adapter_config.json", b"{}"), ("../evil.txt", b"x")):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    with pytest.raises(tarfile.FilterError):
        safe_extract_tgz(archive, tmp_path / "out")
    assert not (tmp_path / "evil.txt").exists()


def test_secrets_parser_and_no_values_in_description(tmp_path, monkeypatch):
    env = tmp_path / "moveguard.env"
    env.write_text('# comment\nexport ADAPTION_API_KEY="pt_live_secret"\nEMPTY=\nOTHER=\'v\'\n', encoding="utf-8")
    assert parse_env_file(env) == {"ADAPTION_API_KEY": "pt_live_secret", "EMPTY": "", "OTHER": "v"}
    monkeypatch.delenv("ADAPTION_API_KEY", raising=False)
    assert load_secret("ADAPTION_API_KEY", env) == "pt_live_secret"
    assert load_secret("EMPTY", env) is None
    desc = describe_secrets(env)
    assert desc == {"ADAPTION_API_KEY": True, "EMPTY": False, "OTHER": True}
    assert "pt_live_secret" not in repr(desc)
    assert load_secret("ADAPTION_API_KEY", Path(tmp_path / "missing.env")) is None


def _zstd_archive(tmp_path, members):
    """Build a .tar.zst like the one Adaption serves (needs libarchive's bsdtar, e.g. Windows System32\\tar.exe)."""
    import subprocess

    from uiprmd_adaption.adaption_client import _bsdtar

    tar = _bsdtar()
    if not tar:
        pytest.skip("bsdtar not available")
    plain = tmp_path / "plain.tar"
    with tarfile.open(plain, "w") as tf:
        for name, data in members:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    archive = tmp_path / "best-checkpoint.tar.zst"
    subprocess.run([tar, "--zstd", "-cf", str(archive), f"@{plain}"], check=True, capture_output=True)
    assert archive.read_bytes()[:4] == b"\x28\xb5\x2f\xfd"
    return archive


def test_safe_extract_handles_zstd_checkpoint(tmp_path):
    archive = _zstd_archive(tmp_path, [("./adapter_config.json", b"{}"), ("./adapter_model.safetensors", b"w")])
    files = safe_extract_tgz(archive, tmp_path / "out")
    assert files == ["./adapter_config.json", "./adapter_model.safetensors"]
    assert (tmp_path / "out" / "adapter_config.json").read_bytes() == b"{}"
    assert not list(tmp_path.glob("*.unpacked.tar"))  # temporary plain tar is cleaned up


def test_safe_extract_zstd_still_blocks_traversal(tmp_path):
    archive = _zstd_archive(tmp_path, [("adapter_config.json", b"{}"), ("../evil.txt", b"x")])
    (tmp_path / "out").mkdir()
    with pytest.raises(tarfile.FilterError):
        safe_extract_tgz(archive, tmp_path / "out" / "ckpt")
    assert not (tmp_path / "out" / "evil.txt").exists()
