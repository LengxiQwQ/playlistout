# -*- coding: utf-8 -*-
"""
Tests for Smart Link & Platform Detector
"""

import pytest
from unittest.mock import patch, MagicMock
from cli.core.detector import (
    SmartDetector,
    PlatformType,
    TargetKind,
    DetectedTarget,
    extract_url_from_text,
    extract_clean_url_or_input,
    extract_user_profile_target,
)


def test_extract_url_from_text():
    raw_text = "5.55 复制打开抖音，看看【小明发布的音乐】 https://v.douyin.com/abc1234/ 欢迎收听！"
    assert extract_url_from_text(raw_text) == "https://v.douyin.com/abc1234/"

    bare_text = "分享链接 163cn.tv/bhsHbRfW 快来听"
    assert extract_url_from_text(bare_text) == "https://163cn.tv/bhsHbRfW"

    no_url = "纯文字没有任何链接"
    assert extract_url_from_text(no_url) is None


def test_detect_netease_urls():
    p, _ = SmartDetector.detect("https://music.163.com/playlist?id=2756674066", resolve_redirect=False)
    assert p == PlatformType.NETEASE

    p, _ = SmartDetector.detect("https://music.163.com/#/playlist?id=2756674066", resolve_redirect=False)
    assert p == PlatformType.NETEASE

    p, _ = SmartDetector.detect("https://163cn.tv/bhsHbRfW", resolve_redirect=False)
    assert p == PlatformType.NETEASE


def test_detect_qqmusic_urls():
    p, _ = SmartDetector.detect("https://y.qq.com/n/ryqq/playlist/9044196528", resolve_redirect=False)
    assert p == PlatformType.QQMUSIC

    p, _ = SmartDetector.detect("https://i.y.qq.com/n2/m/share/details/taoge.html?id=9044196528", resolve_redirect=False)
    assert p == PlatformType.QQMUSIC

    p, _ = SmartDetector.detect("https://c6.y.qq.com/base/fcgi-bin/u?__=xxx", resolve_redirect=False)
    assert p == PlatformType.QQMUSIC


def test_detect_kuwo_urls():
    p, _ = SmartDetector.detect("https://www.kuwo.cn/playlist_detail/2311665489", resolve_redirect=False)
    assert p == PlatformType.KUWO

    p, _ = SmartDetector.detect("https://m.kuwo.cn/newh5app/playlist_detail/2311665489", resolve_redirect=False)
    assert p == PlatformType.KUWO


def test_detect_qishui_urls_and_ids():
    p, _ = SmartDetector.detect("https://music.douyin.com/qishui/share/playlist?playlist_id=7087507348697186339", resolve_redirect=False)
    assert p == PlatformType.QISHUI

    p, _ = SmartDetector.detect("https://qishui.com/share/playlist?playlist_id=7087507348697186339", resolve_redirect=False)
    assert p == PlatformType.QISHUI

    # 19 位纯数字 Snowflake ID 默认进入 AMBIGUOUS_DIGITS (不再无条件强判汽水)
    p, text = SmartDetector.detect("7087507348697186339", resolve_redirect=False)
    assert p == PlatformType.AMBIGUOUS_DIGITS
    assert text == "7087507348697186339"

    # 通过 resolve_target 指定 -p qishui 时明确为汽水歌单
    t = SmartDetector.resolve_target("7087507348697186339", platform="qishui")
    assert t.platform == PlatformType.QISHUI
    assert t.kind == TargetKind.PLAYLIST
    assert t.value == "7087507348697186339"


def test_detect_kugou_urls():
    p, _ = SmartDetector.detect("https://www.kugou.com/yy/special/single/546903.html", resolve_redirect=False)
    assert p == PlatformType.KUGOU

    p, _ = SmartDetector.detect("https://activity.kugou.com/h5/songlist/?global_specialid=collection_3_1504683618_2_0", resolve_redirect=False)
    assert p == PlatformType.KUGOU

    p, _ = SmartDetector.detect("https://m.kugou.com/songlist/gcid_3zr52qfrzaz06a/", resolve_redirect=False)
    assert p == PlatformType.KUGOU


def test_detect_ambiguous_digits():
    p, text = SmartDetector.detect("12345678", resolve_redirect=False)
    assert p == PlatformType.AMBIGUOUS_DIGITS
    assert text == "12345678"

    p, text = SmartDetector.detect("2756674066", resolve_redirect=False)
    assert p == PlatformType.AMBIGUOUS_DIGITS
    assert text == "2756674066"


def test_detect_unknown():
    p, _ = SmartDetector.detect("https://example.com/not_music", resolve_redirect=False)
    assert p == PlatformType.UNKNOWN

    p, _ = SmartDetector.detect("随机测试字符串", resolve_redirect=False)
    assert p == PlatformType.UNKNOWN


def test_detect_with_mocked_redirect():
    with patch("requests.get") as mock_get:
        mock_resp = MagicMock()
        mock_resp.status_code = 302
        mock_resp.headers = {"Location": "https://music.163.com/playlist?id=18429425523"}
        mock_get.return_value = mock_resp

        p, resolved_url = SmartDetector.detect("https://163cn.tv/bhsHbRfW", resolve_redirect=True)
        assert p == PlatformType.NETEASE
        assert "music.163.com" in resolved_url


def test_extract_clean_url_or_input_app_share_texts():
    # 模拟各类移动端 App 分享文案污染
    netease_share = "分享网易云歌单：https://music.163.com/playlist?id=2756674066 来自网易云音乐客户端"
    assert extract_clean_url_or_input(netease_share) == "https://music.163.com/playlist?id=2756674066"

    qq_share = "【周杰伦精选】https://y.qq.com/n/ryqq/playlist/9044196528 (分享自QQ音乐)"
    assert extract_clean_url_or_input(qq_share) == "https://y.qq.com/n/ryqq/playlist/9044196528"

    # 无协议头的裸域名
    bare_domain = "来听听我的歌单 y.qq.com/n/ryqq/playlist/9044196528 超好听"
    assert extract_clean_url_or_input(bare_domain) == "https://y.qq.com/n/ryqq/playlist/9044196528"

    # 标号纯数字前缀清洗
    assert extract_clean_url_or_input("QQ: 3197635836") == "3197635836"
    assert extract_clean_url_or_input("歌单：2756674066") == "2756674066"
    assert extract_clean_url_or_input("UID: 1825474783") == "1825474783"


def test_extract_user_profile_target():
    # QQ 音乐用户主页检测
    qq_profile_1 = "https://y.qq.com/n/ryqq/profile/3197635836"
    assert extract_user_profile_target(qq_profile_1) == (PlatformType.QQMUSIC, "3197635836")

    qq_profile_2 = "https://y.qq.com/portal/profile.html?uin=3197635836"
    assert extract_user_profile_target(qq_profile_2) == (PlatformType.QQMUSIC, "3197635836")

    qq_share_profile = "https://i.y.qq.com/n2/m/share/profile_duo/index.html?uin=3197635836"
    assert extract_user_profile_target(qq_share_profile) == (PlatformType.QQMUSIC, "3197635836")

    # 网易云音乐用户主页检测
    netease_profile_1 = "https://music.163.com/#/user/home?id=1825474783"
    assert extract_user_profile_target(netease_profile_1) == (PlatformType.NETEASE, "1825474783")

    netease_profile_2 = "https://music.163.com/user/1825474783"
    assert extract_user_profile_target(netease_profile_2) == (PlatformType.NETEASE, "1825474783")

    # 酷狗音乐用户主页检测
    kugou_profile = "https://www.kugou.com/user/detail?uid=12345678"
    assert extract_user_profile_target(kugou_profile) == (PlatformType.KUGOU, "12345678")

    # 普通歌单链接不应被判定为用户主页
    assert extract_user_profile_target("https://music.163.com/playlist?id=2756674066") is None
    assert extract_user_profile_target("https://y.qq.com/n/ryqq/playlist/9044196528") is None


# ─────────────────────────────────────────────────────────────
# Phase 1: 统一目标识别与域名收紧测试
# ─────────────────────────────────────────────────────────────

def test_gap_non_music_qq_rejected():
    """非音乐 QQ 链接 (如新闻、文档、空间) 不得被误识别为 QQ 音乐"""
    p, _ = SmartDetector.detect("https://news.qq.com/article/12345", resolve_redirect=False)
    assert p == PlatformType.UNKNOWN


def test_gap_douyin_video_rejected():
    """普通抖音短视频/图文链接不得直接被当作汽水音乐歌单"""
    p, _ = SmartDetector.detect("https://www.douyin.com/video/7123456789012345678", resolve_redirect=False)
    assert p == PlatformType.UNKNOWN


def test_gap_19_digits_not_forced_qishui():
    """18/19 位纯数字 ID 应进入受控歧义处理，而不是无条件强判汽水音乐"""
    p, _ = SmartDetector.detect("7087507348697186339", resolve_redirect=False)
    assert p == PlatformType.AMBIGUOUS_DIGITS


def test_resolve_target_comprehensive():
    """验证 SmartDetector.resolve_target 对所有平台、歌单与用户目标的准确解析"""

    # 1. QQ 歌单 URL -> playlist
    t = SmartDetector.resolve_target("https://y.qq.com/n/ryqq/playlist/9044196528", resolve_redirect=False)
    assert t.platform == PlatformType.QQMUSIC
    assert t.kind == TargetKind.PLAYLIST
    assert "9044196528" in t.value

    # 2. QQ 用户主页 -> user
    t = SmartDetector.resolve_target("https://y.qq.com/n/ryqq/profile/3197635836", resolve_redirect=False)
    assert t.platform == PlatformType.QQMUSIC
    assert t.kind == TargetKind.USER
    assert t.value == "3197635836"

    # 3. QQ 号标签输入 -> user
    t = SmartDetector.resolve_target("QQ号: 1160951354", resolve_redirect=False)
    assert t.platform == PlatformType.QQMUSIC
    assert t.kind == TargetKind.USER
    assert t.value == "1160951354"

    t = SmartDetector.resolve_target("QQ: 1160951354", resolve_redirect=False)
    assert t.platform == PlatformType.QQMUSIC
    assert t.kind == TargetKind.USER
    assert t.value == "1160951354"

    # 4. 网易云歌单 URL -> playlist
    t = SmartDetector.resolve_target("https://music.163.com/playlist?id=2756674066", resolve_redirect=False)
    assert t.platform == PlatformType.NETEASE
    assert t.kind == TargetKind.PLAYLIST

    # 5. 网易云用户主页 -> user
    t = SmartDetector.resolve_target("https://music.163.com/user/1825474783", resolve_redirect=False)
    assert t.platform == PlatformType.NETEASE
    assert t.kind == TargetKind.USER
    assert t.value == "1825474783"

    # 6. UID 标签输入 -> user
    t = SmartDetector.resolve_target("UID: 1825474783", resolve_redirect=False)
    assert t.platform == PlatformType.NETEASE
    assert t.kind == TargetKind.USER
    assert t.value == "1825474783"

    t = SmartDetector.resolve_target("用户: 1825474783", resolve_redirect=False)
    assert t.platform == PlatformType.NETEASE
    assert t.kind == TargetKind.USER
    assert t.value == "1825474783"

    # 7. 酷狗用户主页 -> user
    t = SmartDetector.resolve_target("https://www.kugou.com/user/detail?uid=12345678", resolve_redirect=False)
    assert t.platform == PlatformType.KUGOU
    assert t.kind == TargetKind.USER
    assert t.value == "12345678"

    # 8. 普通 qq.com / douyin.com 页面 -> unknown
    t = SmartDetector.resolve_target("https://news.qq.com/article/12345", resolve_redirect=False)
    assert t.platform == PlatformType.UNKNOWN
    assert t.kind == TargetKind.UNKNOWN

    t = SmartDetector.resolve_target("https://www.douyin.com/video/7123456789012345678", resolve_redirect=False)
    assert t.platform == PlatformType.UNKNOWN
    assert t.kind == TargetKind.UNKNOWN

    # 9. 纯数字 ID 歧义与参数控制
    # 无平台: ambiguous
    t = SmartDetector.resolve_target("2756674066", resolve_redirect=False)
    assert t.platform == PlatformType.AMBIGUOUS_DIGITS
    assert t.kind == TargetKind.AMBIGUOUS
    assert t.value == "2756674066"

    # 指定 -p netease: playlist
    t = SmartDetector.resolve_target("2756674066", platform="netease", resolve_redirect=False)
    assert t.platform == PlatformType.NETEASE
    assert t.kind == TargetKind.PLAYLIST
    assert t.value == "2756674066"

    # 指定 -p netease + is_user: user
    t = SmartDetector.resolve_target("1825474783", platform="netease", is_user=True, resolve_redirect=False)
    assert t.platform == PlatformType.NETEASE
    assert t.kind == TargetKind.USER
    assert t.value == "1825474783"

    # 指定 -p qqmusic + is_user: user
    t = SmartDetector.resolve_target("1160951354", platform="qqmusic", is_user=True, resolve_redirect=False)
    assert t.platform == PlatformType.QQMUSIC
    assert t.kind == TargetKind.USER
    assert t.value == "1160951354"


def test_resolve_target_marks_playlist_inputs_for_user_conflict():
    """验证 is_playlist_input 标记：明确歌单目标为 True，用户标识为 False。"""
    # 歌单 URL -> playlist 标记
    t = SmartDetector.resolve_target("https://y.qq.com/n/ryqq/playlist/9044196528", resolve_redirect=False)
    assert t.is_playlist_input is True

    # 歌单标签 -> playlist 标记
    t = SmartDetector.resolve_target("歌单: 2756674066", resolve_redirect=False)
    assert t.platform == PlatformType.AMBIGUOUS_DIGITS
    assert t.is_playlist_input is True

    # 歌单 URL + --user 强制用户模式，仍保留歌单标记（供 CLI 互斥拦截）
    t = SmartDetector.resolve_target("https://music.163.com/playlist?id=2756674066", is_user=True, resolve_redirect=False)
    assert t.kind == TargetKind.USER
    assert t.is_playlist_input is True

    # 酷狗 gcid 歌单 ID -> playlist 标记
    t = SmartDetector.resolve_target("gcid_abcdef123456", resolve_redirect=False)
    assert t.platform == PlatformType.KUGOU
    assert t.is_playlist_input is True

    # 用户主页 / 标签 / 纯数字 + --user 不标记为歌单
    t = SmartDetector.resolve_target("https://y.qq.com/n/ryqq/profile?uin=1160951354", resolve_redirect=False)
    assert t.kind == TargetKind.USER
    assert t.is_playlist_input is False

    t = SmartDetector.resolve_target("QQ号: 1160951354", resolve_redirect=False)
    assert t.kind == TargetKind.USER
    assert t.is_playlist_input is False

    t = SmartDetector.resolve_target("1160951354", platform="qqmusic", is_user=True, resolve_redirect=False)
    assert t.kind == TargetKind.USER
    assert t.is_playlist_input is False


def test_encrypted_qq_uin_and_non_playlist_noise_rejection():
    """验证 QQ 音乐加密 ow* UIN 识别，以及纯文字/非歌单链接拦截"""
    prof = extract_user_profile_target("https://y.qq.com/n/ryqq_v2/profile/like/song?uin=owEk7ins7K-soc")
    assert prof == (PlatformType.QQMUSIC, "owEk7ins7K-soc")

    t_enc = SmartDetector.resolve_target("https://y.qq.com/n/ryqq_v2/profile?uin=owEk7ins7K-soc", resolve_redirect=False)
    assert t_enc.platform == PlatformType.QQMUSIC
    assert t_enc.kind == TargetKind.USER
    assert t_enc.value == "owEk7ins7K-soc"

    for noise in (
        "QQ音乐",
        "网易云音乐",
        "https://music.163.com/",
        "https://open.spotify.com/album/5xEgbxKk8f0VYkoCuuFZaX",
        "https://music.douyin.com/qishui/share/track?track_id=7701914950638536730",
        "https://activity.kugou.com/share/v-c7b4da67/index.html?id=8baea95b425d5284a7453ce984c80ea5",
    ):
        p, _ = SmartDetector.detect(noise, resolve_redirect=False)
        assert p == PlatformType.UNKNOWN, f"Expected UNKNOWN for non-playlist noise: {noise}"

    # 兼容 QQ 音乐 profile 中的 hosteuin 与末尾 ** 号
    prof_euin = extract_user_profile_target("https://y.qq.com/portal/profile.html?hosteuin=oi6q7iCi7Kci7c**")
    assert prof_euin == (PlatformType.QQMUSIC, "oi6q7iCi7Kci7c")


def test_netease_weibo_direct_share_multi_hop_redirect():
    """验证 #61 网易云微博历史跳转链接支持多跳重定向展开至真实歌单页"""
    from cli.netease.netease_playlist_export import extract_playlist_id

    hop1 = MagicMock(status_code=302, headers={"Location": "https://music.163.com/share/sina/direct/13/13729122905"})
    hop2 = MagicMock(status_code=302, headers={"Location": "http://music.163.com/playlist?id=13729122905"})

    with patch("requests.request", side_effect=[hop1, hop2]):
        p, resolved = SmartDetector.detect(
            "http://music.163.com/share/sina/direct/13/13729122905?uid=4149965231",
            resolve_redirect=True,
        )
        assert p == PlatformType.NETEASE
        assert "playlist?id=13729122905" in resolved

    song_redirect = MagicMock(status_code=302, headers={"Location": "https://music.163.com/song?id=123456"})
    with patch("requests.request", side_effect=[song_redirect]):
        p_song, _ = SmartDetector.detect("https://163cn.tv/songlink", resolve_redirect=True)
        assert p_song == PlatformType.UNKNOWN

    with patch("requests.get", side_effect=[hop1, hop2]):
        pid = extract_playlist_id("http://music.163.com/share/sina/direct/13/13729122905?uid=4149965231")
        assert pid == "13729122905"


def test_detector_rejects_spoofed_domains_and_plain_youtube_urls():
    """验证严格主机名匹配防 evil-163.com 欺骗、收紧 /s/ 短链规则、拦截无 list= 的普通 YouTube 链接"""
    spoofed_urls = [
        "https://evil-163.com/playlist?id=2756674066",
        "https://music.163.com.evil.com/playlist?id=2756674066",
        "https://evil-y.qq.com/n/ryqq/playlist/9044196528",
        "https://evil-kugou.com/songlist/gcid_abc123/",
        "https://evil-kuwo.cn/playlist_detail/2311665489",
        "https://evil-migu.cn/v5/#/playlist/236858196",
        "https://evil-qishui.com/share/playlist?playlist_id=7087507348697186339",
        "https://evil.com/s/abcdef123",
        "https://evil.com/?redirect=music.163.com/playlist?id=123",
    ]
    with patch("requests.request", side_effect=AssertionError("Must never issue HTTP requests for untrusted domains!")) as mock_req:
        for url in spoofed_urls:
            p, _ = SmartDetector.detect(url, resolve_redirect=True)
            assert p == PlatformType.UNKNOWN, f"Spoofed URL must be UNKNOWN: {url}"
        mock_req.assert_not_called()

    # 用户主页域名防欺骗
    assert extract_user_profile_target("https://evil-163.com/user/home?id=1825474783") is None
    assert extract_user_profile_target("https://evil-y.qq.com/n/ryqq/profile/3197635836") is None
    assert extract_user_profile_target("https://evil-kugou.com/user/detail?uid=12345678") is None

    # 普通 YouTube 单视频/首页链接（无 list=）拦截为 UNKNOWN
    for non_playlist_yt in (
        "https://www.youtube.com/",
        "https://music.youtube.com/",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://youtu.be/dQw4w9WgXcQ",
        "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/playlist",
    ):
        p, _ = SmartDetector.detect(non_playlist_yt, resolve_redirect=False)
        assert p == PlatformType.UNKNOWN, f"Non-playlist YouTube URL must be UNKNOWN: {non_playlist_yt}"

    # 带有 list= 的 YouTube 歌单链接仍正常识别
    for valid_yt in (
        "https://music.youtube.com/playlist?list=PLrAlXlWqjN2test1234567890",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAlXlWqjN2test1234567890",
        "https://youtu.be/dQw4w9WgXcQ?list=PLrAlXlWqjN2test1234567890",
    ):
        p, _ = SmartDetector.detect(valid_yt, resolve_redirect=False)
        assert p == PlatformType.YTMUSIC


def test_resolve_shortlink_ssrf_protections():
    """验证 cli.core.http.resolve_shortlink 逐跳协议/凭证/端口/主机白名单 SSRF 防护"""
    from cli.core.http import resolve_shortlink, validate_shortlink_url

    # 1. 首跳非法目标直接拦截，零 HTTP 请求
    unsafe_initial = [
        "http://127.0.0.1/s/admin",
        "http://169.254.169.254/latest/meta-data/",
        "https://evil.com/s/short",
        "https://evil-163.com/playlist?id=123",
        "https://user:pass@163cn.tv/abc",
        "https://163cn.tv:8443/abc",
        "http://163cn.tv:8080/abc",
        "ftp://163cn.tv/abc",
        "file:///etc/passwd",
        "javascript:alert(1)",
    ]
    with patch("requests.request", side_effect=AssertionError("SSRF request must be blocked before network!")):
        for bad_url in unsafe_initial:
            assert validate_shortlink_url(bad_url) is False
            res = resolve_shortlink(bad_url)
            assert res == bad_url

    # 2. 重定向跳向非法主机/协议/凭证/端口时立即中止，绝不跟进且绝不返回恶意 URL
    malicious_locations = [
        "http://169.254.169.254/latest/meta-data/",
        "http://127.0.0.1:8080/internal",
        "https://evil-163.com/playlist?id=999",
        "file:///etc/passwd",
        "https://user:pass@music.163.com/playlist?id=123",
        "https://music.163.com:8443/playlist?id=123",
    ]
    for mal_loc in malicious_locations:
        hop = MagicMock(status_code=302, headers={"Location": mal_loc})
        with patch("requests.request", return_value=hop) as mock_req:
            resolved = resolve_shortlink("https://163cn.tv/safeStart")
            assert mock_req.call_count == 1
            assert resolved == "https://163cn.tv/safeStart"
            assert mal_loc not in resolved

    # 3. 合法相对重定向正常展开
    rel_hop = MagicMock(status_code=302, headers={"Location": "/playlist?id=2756674066"})
    with patch("requests.request", return_value=rel_hop) as mock_req:
        resolved = resolve_shortlink("https://music.163.com/share/test")
        assert mock_req.call_count == 1
        assert resolved == "https://music.163.com/playlist?id=2756674066"




