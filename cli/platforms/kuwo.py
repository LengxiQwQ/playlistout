# -*- coding: utf-8 -*-
"""
Playlist Out CLI Kuwo Music Platform Adapter
============================================
Integrates Kuwo Music (kuwo.cn) into the unified CLI.
"""

from typing import Optional

from .base import BasePlatformAdapter, resolve_track_status
from .registry import register_platform
from ..core.models import NormalizedPlaylist, NormalizedTrack

from cli.kuwo.kuwo_playlist_export import (
    extract_playlist_id,
    get_playlist_info,
)


@register_platform
class KuwoAdapter(BasePlatformAdapter):
    platform_id = "kuwo"
    display_name = "酷我音乐"
    description = "歌单链接 / 分享短链 / 歌单 ID"
    aliases = ["kuwo", "kw"]
    supports_playlist = True
    supports_user_playlists = False
    requires_user_auth = False
    supported_channels = ()

    def fetch_playlist(self, raw_input: str, **options) -> Optional[NormalizedPlaylist]:
        text = (raw_input or "").strip()
        pid = extract_playlist_id(text)
        if not pid:
            return None

        info = get_playlist_info(pid)
        if not info:
            return None

        playlist_title, raw_tracks, author, cover_url, playlist_id = info
        tracks = []
        for i, t in enumerate(raw_tracks, 1):
            name = t[0] if len(t) > 0 else ""
            singers = t[1] if len(t) > 1 else ""
            album = t[2] if len(t) > 2 else ""
            duration_str = t[3] if len(t) > 3 else ""
            status_text = t[4] if len(t) > 4 else "正常"
            cover = t[5] if len(t) > 5 else ""
            tid = t[6] if len(t) > 6 else ""
            dt_ms = t[7] if len(t) > 7 and isinstance(t[7], (int, float)) and t[7] > 0 else None
            release_date = t[8] if len(t) > 8 else None
            max_quality = t[9] if len(t) > 9 else None

            status, is_avail, is_vip, norm_status_text = resolve_track_status(status_text)
            source_url = f"https://www.kuwo.cn/play_detail/{tid}" if tid else None

            tracks.append(
                NormalizedTrack(
                    index=i,
                    title=name or "未知歌曲",
                    artist=singers or "未知歌手",
                    album=album or "",
                    id=str(tid or ""),
                    cover_url=cover or "",
                    duration_ms=dt_ms,
                    duration_str=duration_str,
                    release_date=release_date,
                    is_available=is_avail,
                    is_vip=is_vip,
                    status=status,
                    status_text=norm_status_text,
                    max_quality=max_quality,
                    source_url=source_url,
                )
            )

        extra = getattr(info, "extra_meta", {}) if hasattr(info, "extra_meta") else (info[5] if len(info) > 5 and isinstance(info[5], dict) else {})
        raw_tc = extra.get("track_count")
        loaded_count = len(tracks)
        track_count = max(int(raw_tc), loaded_count) if raw_tc else loaded_count
        is_partial = bool(raw_tc and loaded_count < int(raw_tc))

        return NormalizedPlaylist(
            platform=self.platform_id,
            id=str(playlist_id or pid),
            name=playlist_title.strip() if playlist_title else f"酷我歌单_{pid}",
            creator=author or "酷我用户",
            cover_url=cover_url or "",
            description=extra.get("description") or "",
            source_url=f"https://www.kuwo.cn/playlist_detail/{pid}",
            track_count=track_count,
            play_count=extra.get("play_count"),
            tags=extra.get("tags") or [],
            is_partial=is_partial,
            tracks=tracks,
        )
