# -*- coding: utf-8 -*-
"""
Playlist Out CLI HTTP Layer
===========================
Session management, IPv4 prioritization, and shortlink redirect resolution.
"""

import re
import socket
import threading
from contextlib import contextmanager
from typing import Iterable, Optional
from urllib.parse import urljoin, urlparse
import requests

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/120.0.0.0 Safari/537.36"
)

MOBILE_USER_AGENT = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1"
)


def reset_gai_family():
    """重置 urllib3 的网络栈解析策略为系统默认双栈 (支持 IPv6)"""
    try:
        import urllib3.util.connection as urllib3_cn
        from urllib3.util.connection import HAS_IPV6
        urllib3_cn.allowed_gai_family = lambda: (socket.AF_UNSPEC if HAS_IPV6 else socket.AF_INET)
    except Exception:
        pass


# urllib3 的网络族解析开关是进程级全局变量；用模块级可重入锁串行化 IPv4
# fallback 窗口，避免并发调用时互相踩踏（CLI 自身为单线程执行模型）。
_ipv4_fallback_lock = threading.RLock()


@contextmanager
def ipv4_fallback_context():
    """
    在发生连接错误或特定超时时，临时切换到仅 IPv4 重试的上下文。

    线程安全与隔离契约：
    - 通过模块级 ``RLock`` 串行化整个 fallback 窗口，保证并发调用时全局网络族
      开关的切换与恢复顺序正确（支持嵌套）。
    - ``allowed_gai_family`` 为进程级全局开关：fallback 窗口内其他线程发起的
      新连接会短暂同样走 IPv4。CLI 本身为单线程执行模型；如将本模块用于并发
      场景，请让并发请求各自使用独立的 ``requests.Session`` 并接受这一短暂降级。
    """
    with _ipv4_fallback_lock:
        orig = None
        try:
            import urllib3.util.connection as urllib3_cn
            orig = getattr(urllib3_cn, "allowed_gai_family", None)
            urllib3_cn.allowed_gai_family = lambda: socket.AF_INET
            yield
        finally:
            try:
                if orig is not None:
                    import urllib3.util.connection as urllib3_cn
                    urllib3_cn.allowed_gai_family = orig
                else:
                    reset_gai_family()
            except Exception:
                pass


def request_with_ipv4_fallback(method: str, url: str, **kwargs) -> requests.Response:
    """
    发起 HTTP 请求。
    首先使用系统标准双栈网络（支持 IPv6）。
    若遇到连接超时或握手失败等 ConnectionError，自动回退到 IPv4-only 重试一次。
    """
    try:
        return requests.request(method, url, **kwargs)
    except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as initial_err:
        try:
            with ipv4_fallback_context():
                return requests.request(method, url, **kwargs)
        except Exception:
            raise initial_err


# 初始化时确保遵循双栈网络策略
reset_gai_family()


def get_default_headers(mobile: bool = False) -> dict:
    return {
        "User-Agent": MOBILE_USER_AGENT if mobile else DEFAULT_USER_AGENT,
        "Accept": "*/*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }


# 短链首跳允许的音乐平台主机白名单（对齐 worker/src/providers/shortlink.ts 与各平台 input.ts）
ALLOWED_SHORTLINK_INITIAL_DOMAINS = (
    "163cn.tv",
    "music.163.com",
    "y.music.163.com",
    "y.qq.com",
    "music.qq.com",
    "kugou.com",
    "kuwo.cn",
    "qishui.douyin.com",
    "music.douyin.com",
    "v.douyin.com",
    "qishui.com",
    "migu.cn",
)

# 短链重定向后续跳允许的落地平台主机白名单
ALLOWED_SHORTLINK_REDIRECT_DOMAINS = ALLOWED_SHORTLINK_INITIAL_DOMAINS + (
    "163.com",
    "qq.com",
    "douyin.com",
    "iesdouyin.com",
    "snssdk.com",
)


def is_allowed_shortlink_host(
    hostname: Optional[str],
    allowed_domains: Iterable[str] = ALLOWED_SHORTLINK_REDIRECT_DOMAINS,
) -> bool:
    """严格主机名白名单校验：精确匹配或合法子域名（.endswith('.' + domain)）。"""
    host = (hostname or "").strip().lower().rstrip(".")
    if not host:
        return False
    return any(host == domain or host.endswith(f".{domain}") for domain in allowed_domains)


def validate_shortlink_url(
    url: str,
    allowed_domains: Iterable[str] = ALLOWED_SHORTLINK_REDIRECT_DOMAINS,
) -> bool:
    """
    短链 SSRF 逐跳安全校验：
    1. 仅允许 http / https 协议；
    2. 严禁内嵌 username / password 凭证；
    3. 严禁非标准端口（仅允许省略端口或 http:80 / https:443）；
    4. 主机名必须命中合法平台白名单。
    """
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urlparse(url)
    except Exception:
        return False

    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        return False

    if parsed.username is not None or parsed.password is not None or "@" in (parsed.netloc or ""):
        return False

    try:
        port = parsed.port
    except ValueError:
        return False
    if port is not None:
        if not ((scheme == "http" and port == 80) or (scheme == "https" and port == 443)):
            return False

    return is_allowed_shortlink_host(parsed.hostname, allowed_domains)


def _should_continue_shortlink_hops(url: str) -> bool:
    """判断当前 URL 是否仍处于短链/跳转封装路径，需要继续跟随下一跳。"""
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    host = (parsed.hostname or "").lower().rstrip(".")
    path = (parsed.path or "").lower()
    if is_allowed_shortlink_host(host, ("163cn.tv",)):
        return True
    if host in ("music.163.com", "y.music.163.com") and "/share/" in path:
        return True
    if is_allowed_shortlink_host(host, ("y.qq.com", "music.qq.com")) and (host == "c6.y.qq.com" or "fcgi-bin/u" in path):
        return True
    if host in ("t.kugou.com", "t1.kugou.com", "t2.kugou.com", "t3.kugou.com", "t.kuwo.cn", "c.migu.cn", "v.douyin.com"):
        return True
    if is_allowed_shortlink_host(host, ("qishui.douyin.com", "music.douyin.com", "qishui.com", "kuwo.cn")) and "/s/" in path:
        return True
    return False


def resolve_shortlink(url_or_text: str, timeout: int = 8, max_hops: int = 5) -> str:
    """
    安全解析短链接重定向，返回展开后的真实 URL。
    逐跳强制执行协议白名单（仅 http/https）、禁止内嵌凭证与非标准端口、严格主机白名单，
    彻底防止任意 URL SSRF。若目标不合法或解析超时则不发起不安全请求并安全返回。
    """
    if not url_or_text:
        return ""
    text = url_or_text.strip()

    # 显式非 http/https 协议直接拒绝，防止回退到裸域名提取
    if re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*://', text) and not re.match(r'^https?://', text, re.I):
        return text

    # 尝试提取文本中可能存在的 URL（优先在非汉字/非标点处截断）
    m = re.search(r'https?://[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"\'<>`()\[\]{}]+', text, re.I)
    if not m:
        # 支持无协议前缀的常见短链
        m_bare = re.search(
            r'(?:^|[^\w.-])((?:(?:[a-zA-Z0-9-]+\.)*(?:y\.qq\.com|163cn\.tv|kugou\.com|kuwo\.cn|douyin\.com|qishui\.com|migu\.cn))[^\s\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef"\'<>`()\[\]{}]+)',
            text,
            re.I,
        )
        if m_bare:
            target_url = f"https://{m_bare.group(1)}".rstrip('.,;:!?，。！？@')
        else:
            return text
    else:
        target_url = m.group(0).rstrip('.,;:!?，。！？@')

    if not validate_shortlink_url(target_url, ALLOWED_SHORTLINK_INITIAL_DOMAINS):
        return text

    current_url = target_url
    for hop in range(max_hops):
        allowed_for_hop = (
            ALLOWED_SHORTLINK_INITIAL_DOMAINS if hop == 0 else ALLOWED_SHORTLINK_REDIRECT_DOMAINS
        )
        if not validate_shortlink_url(current_url, allowed_for_hop):
            break

        try:
            resp = request_with_ipv4_fallback(
                "GET",
                current_url,
                headers=get_default_headers(mobile=True),
                allow_redirects=False,
                timeout=timeout,
            )
            loc = resp.headers.get("Location") or resp.headers.get("location")
            if resp.status_code in (301, 302, 303, 307, 308) and loc:
                next_url = urljoin(current_url, str(loc).strip())
                if not validate_shortlink_url(next_url, ALLOWED_SHORTLINK_REDIRECT_DOMAINS):
                    break
                current_url = next_url
                if not _should_continue_shortlink_hops(current_url):
                    break
            else:
                break
        except Exception:
            break

    return current_url

