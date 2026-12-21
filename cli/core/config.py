# -*- coding: utf-8 -*-
"""
Playlist Out CLI Local Configuration
====================================
Manages default export directory resolution (~/Downloads/PlaylistOut)
and user-customized output directory persistence (~/.playlistout/config.json).
"""

import json
import os
from typing import Optional


def get_config_dir() -> str:
    """Return ~/.playlistout directory path."""
    return os.path.join(os.path.expanduser("~"), ".playlistout")


def get_config_path() -> str:
    """Return ~/.playlistout/config.json file path."""
    return os.path.join(get_config_dir(), "config.json")


def get_default_output_dir() -> str:
    """
    Return the default user-friendly export directory:
    - ~/Downloads/PlaylistOut (when ~/Downloads exists, or on Windows/macOS)
    - ~/PlaylistOut as fallback
    """
    home = os.path.expanduser("~")
    downloads_dir = os.path.join(home, "Downloads")
    if os.path.isdir(downloads_dir) or os.name == "nt":
        return os.path.join(downloads_dir, "PlaylistOut")
    return os.path.join(home, "PlaylistOut")


def _read_config() -> dict:
    path = get_config_path()
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_config(data: dict) -> None:
    cfg_dir = get_config_dir()
    os.makedirs(cfg_dir, exist_ok=True)
    path = get_config_path()
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def load_apple_names() -> str:
    return 'storefront' if _read_config().get('apple_names') == 'storefront' else 'original'


def save_apple_names(mode: str) -> None:
    config = _read_config()
    config['apple_names'] = mode
    _write_config(config)


def load_saved_output_dir() -> Optional[str]:
    """Load persisted custom output directory if configured."""
    val = _read_config().get("output_dir")
    if isinstance(val, str) and val.strip():
        return os.path.abspath(os.path.expanduser(val.strip()))
    return None


def save_output_dir(new_dir: Optional[str]) -> str:
    """
    Persist custom output directory to ~/.playlistout/config.json.
    Pass None or empty string to reset back to default.
    Returns the effective resolved output directory.
    """
    cfg = _read_config()
    cleaned = (new_dir or "").strip().strip('"').strip("'")
    if not cleaned:
        cfg.pop("output_dir", None)
        _write_config(cfg)
        return get_default_output_dir()

    resolved = os.path.abspath(os.path.expanduser(cleaned))
    cfg["output_dir"] = resolved
    _write_config(cfg)
    return resolved


def resolve_output_dir(cli_output_dir: Optional[str] = None) -> str:
    """
    Resolve effective export directory with strict precedence:
    1. Explicit -o / --output-dir CLI argument
    2. Persisted user setting in ~/.playlistout/config.json
    3. Default ~/Downloads/PlaylistOut
    """
    if cli_output_dir and str(cli_output_dir).strip():
        cleaned = str(cli_output_dir).strip().strip('"').strip("'")
        return os.path.abspath(os.path.expanduser(cleaned))
    saved = load_saved_output_dir()
    if saved:
        return saved
    return get_default_output_dir()
