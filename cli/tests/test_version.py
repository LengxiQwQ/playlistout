# -*- coding: utf-8 -*-
"""
Tests for Playlist Out Version Resolver & Consistency
"""

import json
import os
import sys
from pathlib import Path
import pytest

from cli.core.version import get_version, _CACHED_VERSION


def test_version_consistency_across_packages():
    """Verify that root, web, worker, npm, and scoop manifests share identical versions matching get_version()."""
    repo_root = Path(__file__).resolve().parents[2]

    root_pkg = json.loads((repo_root / "package.json").read_text(encoding="utf-8"))
    web_pkg = json.loads((repo_root / "web" / "package.json").read_text(encoding="utf-8"))
    worker_pkg = json.loads((repo_root / "worker" / "package.json").read_text(encoding="utf-8"))
    npm_pkg = json.loads((repo_root / "distribution" / "npm" / "package.json").read_text(encoding="utf-8"))
    scoop_manifest = json.loads((repo_root / "distribution" / "scoop" / "playlistout.json").read_text(encoding="utf-8"))

    version = get_version(strict=True)

    assert root_pkg["version"] == version
    assert web_pkg["version"] == version
    assert worker_pkg["version"] == version
    assert npm_pkg["version"] == version
    assert scoop_manifest["version"] == version
    assert "persist" not in scoop_manifest
    assert "CLI-SHA256SUMS.txt" in scoop_manifest.get("autoupdate", {}).get("hash", {}).get("url", "")
    assert version != "unknown-dev"
    assert len(version.split(".")) >= 3


def test_npm_wrapper_security_invariants():
    """Verify npm wrapper reads package.json version dynamically and avoids execSync shell injection."""
    repo_root = Path(__file__).resolve().parents[2]
    wrapper_src = (repo_root / "distribution" / "npm" / "bin" / "playlistout.js").read_text(encoding="utf-8")

    assert "execSync" not in wrapper_src
    assert "execFileSync('tar'" in wrapper_src
    assert "res.resume()" in wrapper_src
    assert "new URL(res.headers.location" in wrapper_src
    assert "process.pid" in wrapper_src
    assert "package.json" in wrapper_src


def test_packaging_desktop_entry_and_spec_excludes():
    """Verify Linux desktop entry launches interactive mode (no --help) and spec excludes bloated unused packages."""
    repo_root = Path(__file__).resolve().parents[2]
    install_sh = (repo_root / "cli" / "packaging" / "linux" / "install-desktop.sh").read_text(encoding="utf-8")
    assert 'Exec="$DESKTOP_EXEC_PATH"\n' in install_sh
    assert 'Exec="$DESKTOP_EXEC_PATH" --help' not in install_sh

    spec_src = (repo_root / "cli" / "packaging" / "playlistout.spec").read_text(encoding="utf-8")
    for mod in ('"PIL"', '"Pillow"', '"tkinter"', '"unittest"'):
        assert mod in spec_src


def test_frozen_version_fail_closed(monkeypatch):
    """When frozen, missing package.json must fail closed (raise RuntimeError)."""
    import cli.core.version as version_mod
    monkeypatch.setattr(version_mod, "_CACHED_VERSION", None)
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", "/nonexistent/meipass/path", raising=False)

    with pytest.raises(RuntimeError, match="Missing version metadata in frozen bundle"):
        version_mod.get_version()


def test_frozen_version_reads_meipass(tmp_path, monkeypatch):
    """When frozen and package.json is present in _MEIPASS, return its version."""
    import cli.core.version as version_mod
    monkeypatch.setattr(version_mod, "_CACHED_VERSION", None)
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)

    pkg_file = tmp_path / "package.json"
    pkg_file.write_text(json.dumps({"name": "playlistout", "version": "9.9.9"}), encoding="utf-8")

    assert version_mod.get_version() == "9.9.9"


def test_cli_icon_parity_with_web():
    """Verify generated CLI icons match web assets sourced from logo-master.png."""
    import hashlib
    repo_root = Path(__file__).resolve().parents[2]

    web_ico = (repo_root / "web" / "public" / "favicon.ico").read_bytes()
    cli_ico = (repo_root / "cli" / "packaging" / "icon.ico").read_bytes()
    assert hashlib.md5(cli_ico).hexdigest() == hashlib.md5(web_ico).hexdigest()

    web_png = (repo_root / "web" / "public" / "logo-256.png").read_bytes()
    cli_png = (repo_root / "cli" / "packaging" / "icon.png").read_bytes()
    assert hashlib.md5(cli_png).hexdigest() == hashlib.md5(web_png).hexdigest()

