# Protocol reference: omkarcloud/apple-music-scraper (MIT); see THIRD-PARTY-NOTICES.md.
import base64
from urllib.parse import urlparse, urljoin, urlunparse, parse_qsl, urlencode
import json
import re
from .apple_names import apply_original_names, artists
from .base import BasePlatformAdapter
from .registry import register_platform
from .international import _Requests, _total, _url, _track
from ..core.models import NormalizedPlaylist


def _format_artwork_url(url: str, size: int = 600) -> str:
    if not url or not isinstance(url, str):
        return ''
    dim = str(size)
    return (
        url.replace('{w}', dim)
        .replace('{h}', dim)
        .replace('{c}', 'bb')
        .replace('{f}', 'jpg')
    )


@register_platform
class AppleMusicAdapter(BasePlatformAdapter):
    platform_id = 'applemusic'
    display_name = 'Apple Music'
    description = '歌单链接 / 分享链接'
    aliases = ['applemusic', 'apple-music', 'apple']
    supports_playlist = True
    supports_user_playlists = False
    requires_user_auth = False
    supported_channels = ()

    def fetch_playlist(self, raw_input, **options):
        net = _Requests({'geo.music.apple.com', 'music.apple.com', 'amp-api.music.apple.com'})
        try:
            if urlparse(raw_input).hostname == 'geo.music.apple.com':
                net.get(raw_input)
                raw_input = net.last_url
            match = _url(raw_input, 'music.apple.com', r'/([a-z]{2})/playlist/(?:[^/]+/)?(pl\.[A-Za-z0-9.-]+)/?')
            country, pid = match[1].lower(), match[2]
            html = net.get('https://music.apple.com/us/404', allow404=True)
            asset = re.search(r'src="(/assets/index~[^\"]+\.js)"', html)
            if not asset:
                raise ValueError('Apple Music 网页格式已变化')
            bundle = net.get('https://music.apple.com' + asset[1])
            token = None
            for candidate in re.findall(r'eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}', bundle):
                try:
                    part = candidate.split('.')[1]
                    if json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4))).get('iss') == 'AMPWebPlay':
                        token = candidate
                        break
                except (ValueError, UnicodeDecodeError):
                    continue
            if not token:
                raise ValueError('Apple Music 令牌格式已变化')
            headers = {'authorization': 'Bearer ' + token, 'origin': 'https://music.apple.com', 'referer': 'https://music.apple.com/'}
            root = 'https://amp-api.music.apple.com'
            original = options.get('apple_names', 'original') != 'storefront'
            extra = '&include[songs]=artists&fields[artists]=name' if original else ''
            sources = {}
            data = json.loads(net.get(f'{root}/v1/catalog/{country}/playlists/{pid}?include=tracks&extend=trackCount{extra}', headers))
            if not data.get('data'):
                raise ValueError('歌单未公开或在此地区不可用')
            p = data['data'][0]; a = p['attributes']; total = _total(a.get('trackCount'))
            block = p.get('relationships', {}).get('tracks'); tracks = []; seen = set()
            pagination_incomplete = False
            while True:
                if not isinstance(block, dict) or not isinstance(block.get('data'), list):
                    if tracks:
                        pagination_incomplete = True
                        break
                    raise ValueError('缺少歌曲分页数据')
                for t in block['data']:
                    if t.get('type') not in ('songs', 'music-videos'):
                        continue
                    tid = t.get('id')
                    v = t.get('attributes') or {}
                    title = v.get('name')
                    artist = v.get('artistName')
                    if not tid or not title or not artist:
                        continue
                    if original and t.get('type') == 'songs' and v.get('audioLocale'):
                        sources[tid] = (v['audioLocale'], [art.get('id') for art in artists(t)])
                    art = _format_artwork_url(v.get('artwork', {}).get('url', ''), 600)
                    tracks.append(_track(len(tracks)+1, title, artist, id=tid, album=v.get('albumName', ''), duration_ms=v.get('durationInMillis'), isrc=v.get('isrc'), release_date=v.get('releaseDate'), track_number=v.get('trackNumber'), disc_number=v.get('discNumber'), source_url=v.get('url'), cover_url=art))
                next_link = block.get('next')
                if not next_link:
                    break
                u = urlparse(urljoin(root, next_link))
                if next_link in seen or u.hostname != 'amp-api.music.apple.com' or u.path != f'/v1/catalog/{country}/playlists/{pid}/tracks':
                    raise ValueError('Apple Music 分页异常')
                if not block['data']:
                    if total > 0 and len(tracks) < total:
                        pagination_incomplete = True
                    break
                if len(tracks) >= total:
                    break
                seen.add(next_link)
                params = dict(parse_qsl(u.query, keep_blank_values=True))
                params['limit'] = '100'
                if original:
                    params.update({'include[songs]': 'artists', 'fields[artists]': 'name'})
                next_url = urlunparse(u._replace(query=urlencode(params)))
                try:
                    block = json.loads(net.get(next_url, headers))
                except Exception:
                    if tracks:
                        pagination_incomplete = True
                        break
                    raise
            if total > 0 and not tracks:
                raise ValueError('未取得完整歌单')
            if sources and not pagination_incomplete:
                apply_original_names(net, headers, country, tracks, sources)
            is_partial = pagination_incomplete or (total > 0 and len(tracks) < total)
            nominal_total = max(total, len(tracks)) if total > 0 else len(tracks)
            notes = a.get('description') or {}
            return NormalizedPlaylist(platform='applemusic', id=pid, name=a['name'], creator=a.get('curatorName', ''), description=notes.get('standard', '') if isinstance(notes, dict) else notes, source_url=f'https://music.apple.com/{country}/playlist/{pid}', cover_url=_format_artwork_url(a.get('artwork', {}).get('url', ''), 600), track_count=nominal_total, tracks=tracks, is_partial=is_partial)
        finally:
            net.session.close()
