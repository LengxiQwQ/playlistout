# -*- coding: utf-8 -*-
"""
Tests for Unified Exporter and Models
"""

import os
import json
import tempfile
import pytest

from cli.core.models import NormalizedPlaylist, NormalizedTrack
from cli.core.exporter import (
    export_xlsx,
    export_csv,
    export_json,
    export_txt,
    export_m3u8,
    perform_export,
)
from cli.core.ui import resolve_export_formats


@pytest.fixture
def sample_playlist():
    tracks = [
        NormalizedTrack(
            index=1,
            title="晴天",
            artist="周杰伦",
            album="叶惠美",
            id="0039MnYb0qxYAc",
            cover_url="https://example.com/cover1.jpg",
            duration_ms=269000,
            duration_str="04:29",
            release_date="2003-07-31",
            track_number=3,
            disc_number=1,
            is_available=True,
            is_vip=False,
            status="playable",
            status_text="正常",
            max_quality="FLAC",
            source_url="https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYAc",
            mv_id="m001",
            mv_url="https://y.qq.com/n/ryqq/mv/m001",
        ),
        NormalizedTrack(
            index=2,
            title="七里香",
            artist="周杰伦",
            album="七里香",
            id="002test",
            duration_ms=299000,
            duration_str="04:59",
            is_available=False,
            is_vip=True,
            status="unplayable",
            status_text="下架/无版权",
        ),
    ]
    return NormalizedPlaylist(
        platform="qqmusic",
        id="1001",
        name="测试杰伦歌单",
        creator="JayChou",
        cover_url="https://example.com/pl_cover.jpg",
        description="测试歌单描述",
        source_url="https://y.qq.com/n/ryqq/playlist/1001",
        tracks=tracks,
    )


def test_models_duration_and_counts(sample_playlist):
    assert sample_playlist.loaded_count == 2
    assert sample_playlist.total_duration_ms == 269000 + 299000
    assert "9 分钟" in sample_playlist.formatted_duration


def test_export_json_canonical_schema(tmp_path, sample_playlist):
    out_file = str(tmp_path / "test.json")
    export_json(sample_playlist, out_file)
    assert os.path.exists(out_file)

    with open(out_file, "r", encoding="utf-8") as f:
        data = json.load(f)

    assert data["generator"] == "PlaylistOut"
    assert data["name"] == "测试杰伦歌单"
    assert data["creator"] == "JayChou"
    assert data["platform"] == "qqmusic"
    assert data["id"] == "1001"
    assert data["trackCount"] == 2
    assert data["loadedTrackCount"] == 2
    assert len(data["tracks"]) == 2

    t1 = data["tracks"][0]
    assert t1["title"] == "晴天"
    assert t1["artist"] == "周杰伦"
    assert t1["album"] == "叶惠美"
    assert t1["isVip"] is False
    assert t1["isAvailable"] is True
    assert t1["status"] == "playable"
    assert t1["statusText"] == "正常"
    assert t1["maxQuality"] == "FLAC"
    assert t1["mvId"] == "m001"


def test_export_csv_utf8_bom(tmp_path, sample_playlist):
    out_file = str(tmp_path / "test.csv")
    export_csv(sample_playlist, out_file)
    assert os.path.exists(out_file)

    with open(out_file, "rb") as f:
        raw_bytes = f.read()
    assert raw_bytes.startswith(b'\xef\xbb\xbf')  # UTF-8 BOM

    with open(out_file, "r", encoding="utf-8-sig") as f:
        lines = f.readlines()
    assert len(lines) == 3
    assert "title,artist,album,isrc,duration,url,index,type,vip,status" in lines[0]
    assert "晴天" in lines[1]
    assert "playable" in lines[1]
    assert "七里香" in lines[2]
    assert "unplayable" in lines[2]


def test_export_xlsx(tmp_path, sample_playlist):
    import openpyxl

    out_file = str(tmp_path / "test.xlsx")
    export_xlsx(sample_playlist, out_file)
    assert os.path.exists(out_file)
    assert os.path.getsize(out_file) > 1000

    wb = openpyxl.load_workbook(out_file)
    assert "Tracks" in wb.sheetnames
    assert "Playlist Info" in wb.sheetnames
    ws_tracks = wb["Tracks"]
    assert ws_tracks.max_row == 3
    assert ws_tracks.cell(row=1, column=1).value == "title"
    assert ws_tracks.cell(row=2, column=1).value == "晴天"


def test_export_txt(tmp_path, sample_playlist):
    out_file = str(tmp_path / "test.txt")
    export_txt(sample_playlist, out_file)
    assert os.path.exists(out_file)
    with open(out_file, "r", encoding="utf-8") as f:
        content = f.read()
    assert "==================================================" in content
    assert "歌单名称: 测试杰伦歌单" in content
    assert "导出工具: Playlist Out" in content
    assert "晴天 - 周杰伦 - 叶惠美" in content
    assert "七里香 - 周杰伦 - 七里香 [下架/无版权]" in content


def test_export_m3u8(tmp_path, sample_playlist):
    out_file = str(tmp_path / "test.m3u8")
    export_m3u8(sample_playlist, out_file)
    assert os.path.exists(out_file)
    with open(out_file, "r", encoding="utf-8") as f:
        content = f.read()
    assert "#EXTM3U" in content
    assert "#EXTINF:269,周杰伦 - 晴天" in content
    assert "周杰伦 - 晴天.mp3" in content


def test_perform_export_all_formats(tmp_path, sample_playlist):
    out_dir = str(tmp_path / "all_output")
    files = perform_export(
        sample_playlist,
        output_dir=out_dir,
        formats=["xlsx", "csv", "json", "txt", "m3u8"],
        reveal_folder_flag=False,
    )
    assert len(files) == 5
    for fn in files:
        assert os.path.exists(fn)


def test_resolve_export_formats_parsing():
    assert resolve_export_formats("0") == []
    assert resolve_export_formats("") == ["xlsx", "json", "csv", "txt", "m3u8", "md"]
    assert resolve_export_formats("all") == ["xlsx", "json", "csv", "txt", "m3u8", "md"]
    assert resolve_export_formats("1") == ["xlsx"]
    assert resolve_export_formats("1, 2") == ["xlsx", "json"]
    assert resolve_export_formats("1 2") == ["xlsx", "json"]
    assert resolve_export_formats("xlsx,json") == ["xlsx", "json"]
    assert resolve_export_formats("csv m3u8") == ["csv", "m3u8"]
    assert resolve_export_formats("(1, 2)") == ["xlsx", "json"]
    assert resolve_export_formats("(1,2)") == ["xlsx", "json"]
    assert resolve_export_formats("（1，2）") == ["xlsx", "json"]
    assert resolve_export_formats("(2)") == ["json"]
    assert resolve_export_formats("[1, 3]") == ["xlsx", "csv"]


def test_exporter_xml_illegal_chars_and_ms_timestamps_and_partial_json(tmp_path):
    """P1: XML 控制字符剥离防 openpyxl 崩溃、13位毫秒及异常时间戳保护、partial 省略 totalDuration*、M3U8 换行清洗"""
    import openpyxl
    from cli.core.exporter import sanitize_spreadsheet_cell, export_markdown

    assert sanitize_spreadsheet_cell("\x00\x07Hello\x1fWorld") == "HelloWorld"
    assert sanitize_spreadsheet_cell("\x00=CMD|' /C calc'!A0") == "'=CMD|' /C calc'!A0"

    pl = NormalizedPlaylist(
        platform="netease",
        id="p_edge",
        name="恶意\x00歌单\n#EXTINF:0,injected",
        creator="作者\x0b测试",
        description="第一行\n第二行\x07简介",
        source_url="",
        track_count=10,
        create_time=1704067200000,   # 13 位毫秒时间戳
        update_time=-999,            # 非法负时间戳应安全降级
        is_partial=True,
        tracks=[
            NormalizedTrack(
                index=1,
                title="\x00=SUM(A1:A2)\x08歌名",
                artist="歌手A",
                album="专辑\x0cA",
                duration_ms=200000,
                is_available=None,
                is_vip=None,
                status="",
                status_text="正常",
            ),
        ],
    )

    # 1. XLSX 不触发 IllegalCharacterError 且安全格式化 13 位时间戳、status 兜底不将 None 误判 unplayable
    xlsx_path = str(tmp_path / "edge.xlsx")
    export_xlsx(pl, xlsx_path)
    wb = openpyxl.load_workbook(xlsx_path)
    ws_tracks = wb["Tracks"]
    assert ws_tracks.cell(row=2, column=1).value == "'=SUM(A1:A2)歌名"
    assert ws_tracks.cell(row=2, column=10).value == "playable"
    info_map = {r[0]: r[1] for r in wb["Playlist Info"].iter_rows(values_only=True) if r}
    assert str(info_map["createTime"]).startswith("2024-01-")
    assert info_map["updateTime"] in ("", None)
    wb.close()

    # 2. CSV status 兜底对 is_available=None 不误判为 unplayable
    csv_path = str(tmp_path / "edge.csv")
    export_csv(pl, csv_path)
    csv_text = open(csv_path, encoding="utf-8-sig").read()
    assert ",playable" in csv_text
    assert ",unplayable" not in csv_text

    # 3. Partial JSON 省略 totalDuration/totalDurationMs，保留 loadedDuration/loadedDurationMs
    json_path = str(tmp_path / "edge.json")
    export_json(pl, json_path)
    jdata = json.loads(open(json_path, encoding="utf-8").read())
    assert jdata["isPartial"] is True
    assert "totalDuration" not in jdata
    assert "totalDurationMs" not in jdata
    assert jdata["loadedDurationMs"] == 200000
    assert "loadedDuration" in jdata
    assert jdata["createTime"].startswith("2024-01-")
    assert "updateTime" not in jdata

    # 4. M3U8 #PLAYLIST 单行清洗防换行注入
    m3u8_path = str(tmp_path / "edge.m3u8")
    export_m3u8(pl, m3u8_path)
    m3u8_lines = open(m3u8_path, encoding="utf-8").read().splitlines()
    assert m3u8_lines[0] == "#EXTM3U"
    assert m3u8_lines[1].startswith("#PLAYLIST:")
    assert "#EXTINF:0,injected" in m3u8_lines[1]
    assert not any(line == "#EXTINF:0,injected" for line in m3u8_lines)

    # 5. Markdown 对齐 Web/文档结构（元数据头、简介、source_url 为空时不输出链接、统一 6 列）
    md_path = str(tmp_path / "edge.md")
    export_markdown(pl, md_path)
    md_text = open(md_path, encoding="utf-8").read()
    assert "> **作者**:" in md_text
    assert "> **平台**: netease" in md_text
    assert "> **创建时间**: 2024-01-" in md_text
    assert "> **已解析歌曲**: 1 / 10 首" in md_text
    assert "**歌单链接**" not in md_text
    assert "## 歌单简介" in md_text
    assert "## 曲目列表" in md_text
    assert "| # | 歌曲名 | 歌手 | 专辑 | 时长 | 状态 |" in md_text
    assert "| :-: | :--- | :--- | :--- | :-: | :-: |" in md_text
    assert "200s" in md_text
