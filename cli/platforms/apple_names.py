"""Optional Apple catalog lookups. Keep in sync with worker/src/providers/applemusic/names.ts."""
import collections
import json
import re
import time

import requests

_MAX_DURATION_DELTA_MS = 3000


def _matches_duration(source, candidate):
    return (type(source) in (int, float) and source > 0
            and type(candidate) in (int, float) and candidate > 0
            and abs(source - candidate) <= _MAX_DURATION_DELTA_MS)


_REGIONS = dict(pair.split(':') for pair in (
    'ja:jp ko:kr en:us fr:fr de:de it:it es:es pt:br th:th vi:vn id:id hi:in tr:tr '
    'pl:pl nl:nl sv:se ru:ru ar:sa uk:ua ms:my fi:fi'
).split())
_VERSION = re.compile(r'\b(original ver|live|remix|cover|remaster(?:ed)?|acoustic|instrumental|karaoke)\b')


def _preserves_version(before, after):
    # "Live Together" is a title. "(Live)" is a version.
    suffix = re.split(r'[(\[（]| - ', before.lower(), maxsplit=1)
    return len(suffix) == 1 or all(marker in after.lower() for marker in _VERSION.findall(suffix[1]))


def _target(country, locale):
    lang = locale.lower().split('-')[0]
    region = _REGIONS.get(lang)
    if lang in ('zh', 'yue'):
        region = 'tw' if re.search('hant|tw|hk|mo|yue', locale, re.I) else 'cn'
    if not region or region == country:
        return None
    if lang == 'en' and country in ('cn', 'tw', 'hk', 'kr', 'jp'):
        return country, 'en-US' if country == 'jp' else 'en-GB'
    return region, None


def artists(song):
    rels = song.get('relationships')
    group = rels.get('artists') if isinstance(rels, dict) else None
    data = group.get('data') if isinstance(group, dict) else None
    if not isinstance(data, list) or not all(isinstance(item, dict) and isinstance(item.get('id'), str) for item in data):
        return []
    return data


def _artist_name(artist):
    attrs = artist.get('attributes')
    return attrs.get('name') if isinstance(attrs, dict) else None


def _lookup(net, headers, country, sources):
    groups = collections.defaultdict(list)
    for tid, (locale, _) in sources.items():
        if isinstance(locale, str) and re.fullmatch('[0-9]+', tid):
            key = _target(country, locale)
            if key:
                groups[key].append(tid)
    candidates = {}
    for (region, language), ids in groups.items():
        for start in range(0, len(ids), 300):
            if net.count >= 40 or time.monotonic() + .5 >= net.deadline:
                return candidates
            batch = ids[start:start+300]
            query = f'l={language}&ids=' if language else 'filter[equivalents]='
            url = (f'https://amp-api.music.apple.com/v1/catalog/{region}/songs?{query}'
                   + ','.join(batch) + '&include=artists&fields[artists]=name'
                   '&fields[songs]=name,artistName,albumName,audioLocale,isrc,durationInMillis')
            try:
                response = json.loads(net.get(url, headers))
                by_id = {item['id']: item for item in response['data']}
                mappings = response.get('meta', {}).get('filters', {}).get('equivalents', {})
                for tid in batch:
                    mapped = mappings.get(tid, [])
                    item = by_id.get(tid)
                    if not item and len(mapped) == 1:
                        item = by_id.get(mapped[0]['id'])
                    if item:
                        candidates[tid] = item
            except requests.RequestException:
                return candidates
            except (ValueError, KeyError, TypeError, AttributeError) as error:
                if any(code in str(error) for code in ('HTTP 429', 'HTTP 403', '预算')):
                    return candidates
    return candidates


def enrich_names(tracks, sources, candidates):
    aliases = collections.defaultdict(lambda: collections.defaultdict(set))
    accepted = {}
    for track in tracks:
        tid = track.id
        song = candidates.get(tid)
        if not song or tid not in sources:
            continue
        locale, artist_ids = sources[tid]
        a = song.get('attributes')
        if (not isinstance(a, dict) or locale != a.get('audioLocale')
                or not track.isrc or track.isrc != a.get('isrc')
                or not _matches_duration(track.duration_ms, a.get('durationInMillis'))
                or not artist_ids or not all(artist_ids)
                or artist_ids != [x.get('id') for x in artists(song)]):
            continue
        accepted[track.index] = a
        if tid == song['id'] and locale.split('-')[0] == 'ja':
            for art in artists(song):
                name = _artist_name(art)
                if isinstance(name, str) and re.search('[ぁ-ヿ]', name):
                    aliases[art['id']][name].add(tid)

    for track in tracks:
        a = accepted.get(track.index)
        if not a:
            continue
        song = candidates[track.id]
        title, artist, album = (a.get(k) for k in ('name', 'artistName', 'albumName'))
        if (isinstance(title, str) and title.strip()
                and _preserves_version(track.title, title)):
            track.title = title
        if isinstance(artist, str) and artist.strip():
            track.artist = artist
        if track.id == song['id'] and isinstance(album, str) and album.strip():
            track.album = album
        if a['audioLocale'].split('-')[0] == 'en':
            for art in artists(song):
                names = aliases[art['id']]
                current = _artist_name(art)
                if len(names) != 1 or not isinstance(current, str) or not re.fullmatch('[a-zA-Z0-9 .-]+', current):
                    continue
                name, evidence = next(iter(names.items()))
                if len(evidence) >= 2:
                    track.artist = ''.join(name if part == current else part
                                           for part in re.split('(, | & )', track.artist))


def apply_original_names(net, headers, country, tracks, sources):
    enrich_names(tracks, sources, _lookup(net, headers, country, sources))
