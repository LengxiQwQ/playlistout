from netease_playlist_export import extract_playlist_id, extract_user_id, determine_track_status, export_m3u8, resolve_shortlink
from unittest.mock import patch, MagicMock
import tempfile
import os

def test_extract_id_from_number():
    assert extract_playlist_id("2756674066") == "2756674066"

def test_extract_id_from_url():
    assert extract_playlist_id("https://music.163.com/playlist?id=2756674066") == "2756674066"
    assert extract_playlist_id("https://music.163.com/#/playlist?id=2756674066") == "2756674066"

def test_resolve_shortlink():
    with patch("requests.get") as mock_get:
        mock_resp = MagicMock()
        mock_resp.status_code = 302
        mock_resp.headers = {"Location": "https://music.163.com/playlist?id=18429425523"}
        mock_resp.url = "https://music.163.com/playlist?id=18429425523"
        mock_get.return_value = mock_resp

        assert resolve_shortlink("https://163cn.tv/bhsHbRfW") == "https://music.163.com/playlist?id=18429425523"
        assert resolve_shortlink("163cn.tv/bhsHbRfW") == "https://music.163.com/playlist?id=18429425523"
        assert extract_playlist_id("https://163cn.tv/bhsHbRfW") == "18429425523"
        assert extract_playlist_id("163cn.tv/bhsHbRfW") == "18429425523"

def test_extract_user_id():
    assert extract_user_id("1825474783") == "1825474783"
    assert extract_user_id("https://music.163.com/user/home?id=1825474783") == "1825474783"

def test_determine_track_status():
    assert determine_track_status({'fee': 0}, {'st': -100, 'pl': 0}) == '下架/无版权'
    assert determine_track_status({'fee': 1}, {'st': 0, 'pl': 320000}) == 'VIP专享'
    assert determine_track_status({'fee': 4}, {'st': 0, 'pl': 320000}) == '付费专辑'
    assert determine_track_status({'fee': 0}, {'st': 0, 'pl': 320000}) == '正常'

def test_export_m3u8():
    with tempfile.NamedTemporaryFile(suffix='.m3u8', delete=False) as f:
        tmp_name = f.name
    try:
        sample_tracks = [
            ("晴天", "周杰伦", "叶惠美", "04:29", "正常"),
            ("下架歌曲", "歌手A", "专辑A", "", "下架/无版权"),
        ]
        export_m3u8(tmp_name, "测试歌单", sample_tracks, "作者")
        with open(tmp_name, 'r', encoding='utf-8') as f:
            content = f.read()
        assert "#EXTM3U" in content
        assert "#PLAYLIST:测试歌单" in content
        assert "#EXTINF:269,周杰伦 - 晴天" in content
        assert "周杰伦 - 晴天.mp3" in content
        assert "#EXTINF:-1,歌手A - 下架歌曲" in content
    finally:
        if os.path.exists(tmp_name):
            os.remove(tmp_name)

def test_export_json_cover_url():
    import json
    from netease_playlist_export import export_json
    with tempfile.NamedTemporaryFile(suffix='.json', delete=False) as f:
        tmp_name = f.name
    try:
        sample_tracks = [
            ("晴天", "周杰伦", "叶惠美", "04:29", "正常", "https://p3.music.126.net/sample_cover.jpg", "186016", 269000, "2003-07-31", 3, 1, "5302171", "FLAC"),
            ("七里香", "周杰伦", "七里香", "04:59", "正常", ""),
        ]
        export_json(tmp_name, "测试歌单", sample_tracks, "作者", "https://p1.music.126.net/playlist_cover.jpg", playlist_id="12345")
        with open(tmp_name, 'r', encoding='utf-8') as f:
            data = json.load(f)
        assert data["generator"] == "PlaylistOut"
        assert data["generatorUrl"] == "https://playlistout.lengxiqwq.com"
        assert data["exportedFrom"] == "PlaylistOutCLI"
        assert "exportedAt" in data
        assert data["name"] == "测试歌单"
        assert data["creator"] == "作者"
        assert data["coverUrl"] == "https://p1.music.126.net/playlist_cover.jpg"
        assert data["platform"] == "netease"
        assert data["id"] == "12345"
        assert data["sourceUrl"] == "https://music.163.com/#/playlist?id=12345"
        assert data["trackCount"] == 2
        assert data["loadedTrackCount"] == 2
        assert data["isPartial"] is False
        assert data["totalDuration"] == "9 分钟"
        assert data["totalDurationMs"] == 568000
        assert data["loadedDuration"] == "9 分钟"
        assert data["loadedDurationMs"] == 568000
        assert len(data["tracks"]) == 2
        assert data["tracks"][0]["title"] == "晴天"
        assert data["tracks"][0]["artist"] == "周杰伦"
        assert data["tracks"][0]["album"] == "叶惠美"
        assert data["tracks"][0]["id"] == "186016"
        assert data["tracks"][0]["durationMs"] == 269000
        assert data["tracks"][0]["releaseDate"] == "2003-07-31"
        assert data["tracks"][0]["trackNumber"] == 3
        assert data["tracks"][0]["discNumber"] == 1
        assert data["tracks"][0]["sourceUrl"] == "https://music.163.com/#/song?id=186016"
        assert data["tracks"][0]["coverUrl"] == "https://p3.music.126.net/sample_cover.jpg"
        assert data["tracks"][0]["isVip"] is False
        assert data["tracks"][0]["isAvailable"] is True
        assert data["tracks"][0]["status"] == "playable"
        assert data["tracks"][0]["statusText"] == "正常"
        assert data["tracks"][0]["maxQuality"] == "FLAC"
        assert data["tracks"][0]["mvId"] == "5302171"
        assert data["tracks"][0]["mvUrl"] == "https://music.163.com/#/mv?id=5302171"
        assert "coverUrl" not in data["tracks"][1]
        for t in data["tracks"]:
            assert "artists" not in t
            assert "albumObj" not in t
            assert "rawIds" not in t
    finally:
        if os.path.exists(tmp_name):
            os.remove(tmp_name)


def test_resolve_export_formats_and_ui():
    from netease_playlist_export import resolve_export_formats, terminal_link, REPO_URL, AUTHOR_URL
    assert resolve_export_formats("1") == ["xlsx"]
    assert resolve_export_formats("2") == ["csv"]
    assert resolve_export_formats("3") == ["json"]
    assert resolve_export_formats("4") == ["txt"]
    assert resolve_export_formats("5") == ["m3u8"]
    assert resolve_export_formats("0") == ["xlsx", "csv", "json", "txt", "m3u8"]
    assert resolve_export_formats("") == ["xlsx", "csv", "json", "txt", "m3u8"]
    assert resolve_export_formats("other") == ["xlsx", "csv", "json", "txt", "m3u8"]
    link = terminal_link(REPO_URL, "PlaylistOut")
    assert REPO_URL in link and "\033]8;;" in link
    assert AUTHOR_URL == "https://github.com/LengxiQwQ"


def test_perform_export_output_dir(tmp_path):
    from netease_playlist_export import perform_export
    out_dir = str(tmp_path / "output")
    sample_tracks = [("晴天", "周杰伦", "叶惠美", "04:29", "正常", "")]
    files = perform_export("测试歌单", sample_tracks, "作者", "", "12345", output_dir=out_dir, formats=["csv"], reveal_folder_flag=False)
    assert len(files) == 1
    assert files[0].endswith(".csv")
    assert os.path.exists(files[0])


def test_extract_release_date_fallback_order():
    from netease_playlist_export import extract_release_date
    # Track-level publishTime takes precedence
    assert extract_release_date({
        "publishTime": 1704067200000,
        "al": {"id": 1, "publishTime": 1609459200000},
    }) == "2024-01-01"
    # Fallback to al.publishTime
    assert extract_release_date({
        "publishTime": 0,
        "al": {"id": 1, "publishTime": 1704067200000},
    }) == "2024-01-01"
    # Fallback to album.publishTime
    assert extract_release_date({
        "publishTime": 0,
        "al": {"id": 1},
        "album": {"id": 1, "publishTime": 1722960000000},
    }) == "2024-08-06"
    # All missing or 0 -> None
    assert extract_release_date({"publishTime": 0, "al": {"id": 0}}) is None


def test_backfill_missing_publish_times_recovers_and_fails_open():
    import json
    from netease_playlist_export import backfill_missing_publish_times, extract_release_date

    songs = [
        {"id": 1001, "name": "Has Date", "publishTime": 1704067200000, "al": {"id": 501}},
        {"id": 1002, "name": "Missing Date", "publishTime": 0, "al": {"id": 502}},
        {"id": 1003, "name": "No Album", "publishTime": 0, "al": {"id": 0}},
    ]

    with patch("requests.post") as mock_post:
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "code": 200,
            "songs": [
                {"id": 1002, "album": {"id": 502, "publishTime": 1722960000000}},
            ],
        }
        mock_post.return_value = mock_resp

        backfill_missing_publish_times(songs)

        assert mock_post.call_count == 1
        sent_data = mock_post.call_args.kwargs["data"]
        assert json.loads(sent_data["ids"]) == [1002]
        assert extract_release_date(songs[0]) == "2024-01-01"
        assert extract_release_date(songs[1]) == "2024-08-06"
        assert extract_release_date(songs[2]) is None

    # Fail-open when v1 endpoint raises network error
    songs_fail = [{"id": 2001, "name": "Fail Open", "publishTime": 0, "al": {"id": 601}}]
    with patch("requests.post", side_effect=RuntimeError("timeout")):
        backfill_missing_publish_times(songs_fail)
    assert extract_release_date(songs_fail[0]) is None


