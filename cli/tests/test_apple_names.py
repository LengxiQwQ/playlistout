from cli.core.models import NormalizedTrack
from cli.platforms.apple_names import enrich_names


def test_apple_preserves_versions_source_albums_and_duplicates():
    tracks = [NormalizedTrack(index=i, id='1', title=title, artist='Singer', album='Collection',
                              duration_ms=10000, isrc='JP001')
              for i, title in enumerate(['Live Together', 'Song (Live)', 'Live Together'], 1)]
    tracks[0].duration_ms = 7000
    tracks[1].duration_ms = 13000
    tracks[2].duration_ms = 13001
    candidate = {
        'id': '2',
        'attributes': {'audioLocale': 'ja', 'name': '生きましょうね', 'artistName': '歌手',
                       'albumName': '別のアルバム', 'durationInMillis': 10000, 'isrc': 'JP001'},
        'relationships': {'artists': {'data': [{'id': '8'}]}},
    }
    enrich_names(tracks, {'1': ('ja', ['8'])}, {'1': candidate})
    assert [t.title for t in tracks] == ['生きましょうね', 'Song (Live)', 'Live Together']
    assert [t.artist for t in tracks] == ['歌手', '歌手', 'Singer']
    assert all(t.album == 'Collection' and t.id == '1' for t in tracks)
    assert [t.duration_ms for t in tracks] == [7000, 13000, 13001]
