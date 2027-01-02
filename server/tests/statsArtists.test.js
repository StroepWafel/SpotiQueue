const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { splitArtistNames, mergeArtistCounts } = require('../utils/statsArtists');

describe('splitArtistNames', () => {
  it('splits comma-separated artists and trims each name', () => {
    assert.deepEqual(splitArtistNames('Oliver Tree, Robin Schulz'), ['Oliver Tree', 'Robin Schulz']);
  });

  it('drops blank segments', () => {
    assert.deepEqual(splitArtistNames('Gotye, , Kimbra  ,'), ['Gotye', 'Kimbra']);
  });
});

describe('mergeArtistCounts', () => {
  it('dedupes collaborators into individual totals', () => {
    const rows = [
      { artist_name: 'Oliver Tree, Robin Schulz', count: 3 },
      { artist_name: 'Oliver Tree', count: 3 },
      { artist_name: 'Gotye, Kimbra', count: 2 }
    ];
    assert.deepEqual(mergeArtistCounts(rows), [
      { artist_name: 'Oliver Tree', count: 6 },
      { artist_name: 'Robin Schulz', count: 3 },
      { artist_name: 'Gotye', count: 2 },
      { artist_name: 'Kimbra', count: 2 }
    ]);
  });
});
