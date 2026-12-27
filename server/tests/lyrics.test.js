const { it } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { getLyrics } = require('../utils/lyrics');

it('parses synced lyrics from LRCLIB', async (t) => {
  t.mock.method(axios, 'get', async () => ({
    data: [{ syncedLyrics: '[offset:100]\n[00:02.50]Second\n[00:01.000]First\n[00:03.00]\nplain' }]
  }));
  const lyrics = await getLyrics('Song', 'Artist', 'id');
  assert.equal(lyrics.syncType, 'LINE_SYNCED');
  assert.deepEqual(lyrics.lines.map((l) => [l.words, l.startTimeMs]), [['First', 1100], ['Second', 2600]]);
  assert.equal(await getLyrics('', 'Artist'), null);
});

it('ignores plain lyrics and lookup failures', async (t) => {
  const mock = t.mock.method(axios, 'get', async () => ({ data: [{ plainLyrics: 'la' }] }));
  assert.equal(await getLyrics('Song', 'Artist'), null);
  mock.mock.mockImplementation(async () => { throw new Error('down'); });
  assert.equal(await getLyrics('Song', 'Artist'), null);
});
