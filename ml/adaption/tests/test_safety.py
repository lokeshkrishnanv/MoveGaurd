"""Safety: path-traversal-safe ZIP extraction, safe tar extraction, secrets never echoed."""
from __future__ import annotations

import io
import os
import tarfile
import zipfile
from pathlib import Path

import pytest

import extract_ui_prmd as ex
from uiprmd_adaption.adaption_client import UnsafeArchiveError, check_member, safe_extract_tgz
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


def _tar(path, members):
    """Write a .tgz from (name, type, payload-or-linkname) tuples."""
    with tarfile.open(path, "w:gz") as tf:
        for name, kind, value in members:
            info = tarfile.TarInfo(name)
            info.type = kind
            if kind in (tarfile.SYMTYPE, tarfile.LNKTYPE):
                info.linkname = value
                tf.addfile(info)
            elif kind == tarfile.REGTYPE:
                info.size = len(value)
                tf.addfile(info, io.BytesIO(value))
            else:
                tf.addfile(info)
    return path


CONFIG = ("adapter_config.json", tarfile.REGTYPE, b"{}")


@pytest.mark.parametrize(
    "member",
    [
        # The PoC (ml-checkpoint-tar-filter-cpython-3133): both link types used to be extracted without error.
        ("hard.json", tarfile.LNKTYPE, "adapter_config.json"),
        ("soft.json", tarfile.SYMTYPE, "adapter_config.json"),
        # Link chains such as the published CVE-2025-4517 archive start with a link out of the folder.
        ("escape", tarfile.SYMTYPE, ".."),
        ("abs", tarfile.SYMTYPE, "/etc"),
        ("dev", tarfile.CHRTYPE, b""),
        ("blk", tarfile.BLKTYPE, b""),
        ("pipe", tarfile.FIFOTYPE, b""),
    ],
    ids=lambda m: f"{m[0]}-{m[1]!r}",
)
def test_safe_extract_tgz_rejects_links_and_special_members(tmp_path, member):
    archive = _tar(tmp_path / "ckpt.tgz", [CONFIG, member])
    with pytest.raises(UnsafeArchiveError, match="not allowed"):
        safe_extract_tgz(archive, tmp_path / "out")
    # Nothing at all is written: every member is checked before extraction starts.
    assert list((tmp_path / "out").iterdir()) == []


@pytest.mark.parametrize(
    "name",
    ["/etc/evil.json", "C:/evil.json", "C:evil.json", "\\\\server\\share\\evil.json", "\\evil.json",
     "a/../../evil.json", "a\\..\\..\\evil.json", "..", "adapter.json:stream"],
)
def test_safe_extract_tgz_rejects_unsafe_names(tmp_path, name):
    archive = tmp_path / "ckpt.tgz"
    with tarfile.open(archive, "w:gz") as tf:
        for member_name, data in ((CONFIG[0], b"{}"), (name, b"x")):
            info = tarfile.TarInfo(member_name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    with pytest.raises(tarfile.FilterError):
        safe_extract_tgz(archive, tmp_path / "out")
    assert list((tmp_path / "out").iterdir()) == []
    assert not list(tmp_path.glob("evil*"))


@pytest.mark.skipif(os.name != "nt", reason="reserved device names exist on Windows only")
@pytest.mark.parametrize("name", ["CON", "nul.json", "checkpoint/COM1", "LPT9.txt"])
def test_check_member_rejects_windows_device_names(tmp_path, name):
    with pytest.raises(UnsafeArchiveError, match="reserved"):
        check_member(tarfile.TarInfo(name), tmp_path / "out")


def test_check_member_rejects_names_that_resolve_outside_dest(tmp_path):
    info = tarfile.TarInfo("ok/../../outside.json")
    with pytest.raises(UnsafeArchiveError):
        check_member(info, tmp_path / "out")
    # A NUL cannot travel in a tar header (it ends the name), but a crafted TarInfo is refused too.
    with pytest.raises(UnsafeArchiveError):
        check_member(tarfile.TarInfo("adapter\x00.json"), tmp_path / "out")
    # A plain relative name inside the folder passes.
    check_member(tarfile.TarInfo("ok/inside.json"), tmp_path / "out")


def test_safe_extract_tgz_extracts_plain_files_and_folders(tmp_path):
    archive = tmp_path / "ckpt.tgz"
    with tarfile.open(archive, "w:gz") as tf:
        folder = tarfile.TarInfo("./checkpoint")
        folder.type = tarfile.DIRTYPE
        tf.addfile(folder)
        for name, data in (("./checkpoint/adapter_config.json", b"{}"), ("./checkpoint/adapter_model.safetensors", b"w")):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    files = safe_extract_tgz(archive, tmp_path / "out")
    assert files == ["./checkpoint/adapter_config.json", "./checkpoint/adapter_model.safetensors"]
    assert (tmp_path / "out" / "checkpoint" / "adapter_model.safetensors").read_bytes() == b"w"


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


def test_safe_extract_zstd_rejects_links(tmp_path):
    import subprocess

    from uiprmd_adaption.adaption_client import _bsdtar

    tar = _bsdtar()
    if not tar:
        pytest.skip("bsdtar not available")
    plain = _tar(tmp_path / "plain.tgz", [CONFIG, ("soft.json", tarfile.SYMTYPE, "adapter_config.json")])
    archive = tmp_path / "best-checkpoint.tar.zst"
    subprocess.run([tar, "--zstd", "-cf", str(archive), f"@{plain}"], check=True, capture_output=True)
    with pytest.raises(UnsafeArchiveError):
        safe_extract_tgz(archive, tmp_path / "out")
    assert list((tmp_path / "out").iterdir()) == []
    assert not list(tmp_path.glob("*.unpacked.tar"))


def test_safe_extract_zstd_still_blocks_traversal(tmp_path):
    archive = _zstd_archive(tmp_path, [("adapter_config.json", b"{}"), ("../evil.txt", b"x")])
    (tmp_path / "out").mkdir()
    with pytest.raises(tarfile.FilterError):
        safe_extract_tgz(archive, tmp_path / "out" / "ckpt")
    assert not (tmp_path / "out" / "evil.txt").exists()
