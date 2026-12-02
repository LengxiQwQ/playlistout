# -*- coding: utf-8 -*-
import os
import platform
from unittest.mock import patch

from cli.core import config as cli_config
from cli.core import ui as cli_ui


def test_resolve_output_dir_precedence_and_persistence(tmp_path, monkeypatch):
    fake_home = tmp_path / "home"
    (fake_home / "Downloads").mkdir(parents=True)
    monkeypatch.setattr(os.path, "expanduser", lambda p: str(fake_home) + p[1:] if p.startswith("~") else p)

    default_dir = cli_config.get_default_output_dir()
    assert default_dir == os.path.join(str(fake_home), "Downloads", "PlaylistOut")
    assert cli_config.resolve_output_dir(None) == default_dir

    custom_dir = tmp_path / "My Music Exports"
    saved = cli_config.save_output_dir(f'"{custom_dir}"')
    assert saved == os.path.abspath(str(custom_dir))
    assert cli_config.resolve_output_dir(None) == saved

    explicit_dir = tmp_path / "Explicit"
    assert cli_config.resolve_output_dir(str(explicit_dir)) == os.path.abspath(str(explicit_dir))

    reset_dir = cli_config.save_output_dir(None)
    assert reset_dir == default_dir
    assert cli_config.resolve_output_dir(None) == default_dir


def test_reveal_folder_opens_directory_directly_on_windows(tmp_path, monkeypatch):
    export_dir = tmp_path / "Playlist Out Exports"
    export_dir.mkdir()
    sample_file = export_dir / "【QQ 音乐】中文歌曲2 - 作者.xlsx"
    sample_file.write_text("ok", encoding="utf-8")

    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setattr(platform, "system", lambda: "Windows")

    with patch.object(os, "startfile", create=True) as mock_startfile, patch(
        "cli.core.ui.subprocess.Popen"
    ) as mock_popen:
        cli_ui.reveal_folder(str(sample_file))
        mock_startfile.assert_called_once_with(os.path.abspath(str(export_dir)))
        mock_popen.assert_not_called()
