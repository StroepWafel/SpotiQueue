const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  entryTableFor,
  isListType,
  filterOutBannedTracks,
  mapWhitelistRowToSearchTrack,
  listEntries,
  normalizeSpotifyTrackId,
  parseInstanceConfigBool
} = require('../utils/songLists');

describe('songLists helpers', () => {
  it('maps list → table (both directions)', () => {
    assert.equal(entryTableFor('allow'), 'whitelisted_tracks');
    assert.equal(entryTableFor('deny'), 'banned_tracks');
  });

  it('rejects invalid list types', () => {
    assert.equal(isListType('allow'), true);
    assert.equal(isListType('deny'), true);
    assert.equal(isListType('allowlist'), false);
  });

  it('listEntries returns empty for hostile list values without querying', async () => {
    const result = await listEntries('00000000-0000-0000-0000-000000000001', "'; DROP TABLE--", {});
    assert.deepEqual(result, { entries: [], total: 0 });
  });

  it('normalizeSpotifyTrackId strips URI prefix and query', () => {
    assert.equal(normalizeSpotifyTrackId('spotify:track:abc123'), 'abc123');
    assert.equal(normalizeSpotifyTrackId('  abc123?foo=1  '), 'abc123');
  });

  it('parseInstanceConfigBool treats blacklist default as on when unset', () => {
    assert.equal(parseInstanceConfigBool(null, { defaultWhenUnset: true }), true);
    assert.equal(parseInstanceConfigBool('false', { defaultWhenUnset: true }), false);
    assert.equal(parseInstanceConfigBool('true', { defaultWhenUnset: true }), true);
  });

  it('filterOutBannedTracks removes banned ids from search results', () => {
    const tracks = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' }
    ];
    const filtered = filterOutBannedTracks(tracks, new Set(['b', 'spotify:track:b']));
    assert.deepEqual(filtered.map((t) => t.id), ['a', 'c']);
    assert.equal(filterOutBannedTracks(tracks, new Set()).length, 3);
  });

  it('mapWhitelistRowToSearchTrack normalizes id and fills search shape', () => {
    const track = mapWhitelistRowToSearchTrack({
      track_id: 'spotify:track:abc123',
      track_name: 'Song',
      artist_name: 'Artist',
      album_art: 'https://example.com/art.jpg'
    });
    assert.equal(track.id, 'abc123');
    assert.equal(track.name, 'Song');
    assert.equal(track.artists, 'Artist');
    assert.equal(track.album_art, 'https://example.com/art.jpg');
    assert.equal(track.uri, 'spotify:track:abc123');
    assert.equal(track.explicit, false);
    assert.equal(mapWhitelistRowToSearchTrack({ track_id: '' }), null);
  });
});
