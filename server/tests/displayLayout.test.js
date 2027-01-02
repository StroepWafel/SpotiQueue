const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');

describe('bigscreen layout and lyrics helpers', () => {
  let L; let A;
  const store = new Map();
  before(async () => {
    global.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    global.window = { innerHeight: 1000 };
    L = await loadEsm('client/src/lib/displayLayout.js');
    A = await loadEsm('client/src/lib/albumArtUrl.js');
  });

  it('loads and clamps saved layouts', () => {
    assert.deepEqual(L.loadPillsLayout(), { primary: 'qr', size: 14 });
    store.set('spotiqueue-display-qr-size', '80');
    assert.deepEqual(L.loadPillsLayout(), { primary: 'qr', size: 55 });
    L.savePillsLayout({ primary: 'queue', size: 2 });
    assert.deepEqual(L.loadPillsLayout(), { primary: 'queue', size: 8 });
    L.saveColumnsLayout({ queueSide: 'left', queueWidth: 90 });
    assert.deepEqual(L.loadColumnsLayout(), { queueSide: 'left', queueWidth: 58 });
    assert.equal(L.maxQrPlatePx(388), 200);
    assert.equal(L.maxQrSizeVh(388), 20);
  });

  it('builds an absolute QR link', () => {
    const o = 'http://host:3000';
    assert.equal(L.absoluteQueueUrl('/party', '/x', o), 'http://host:3000/party');
    assert.equal(L.absoluteQueueUrl('', '/party', o), 'http://host:3000/party');
    assert.equal(L.absoluteQueueUrl('http://[', '/party', o), 'http://host:3000/party');
  });

  it('tracks lyric lines and clamps the delay', () => {
    const lines = [{ startTimeMs: 1000 }, { startTimeMs: 2000 }];
    assert.equal(L.computeLyricLineIndex(lines, 500), -1);
    assert.equal(L.computeLyricLineIndex(lines, 1500), 0);
    assert.equal(L.computeLyricLineIndex(lines, 9000), 1);
    assert.equal(L.clampLyricsDelaySeconds('0.5'), 0.6);
    assert.equal(L.clampLyricsDelaySeconds(-9), -2.4);
    assert.equal(L.formatDuration(65000), '1:05');
  });

  it('proxies Spotify album art for aura sampling', () => {
    const art = 'https://i.scdn.co/image/abc';
    assert.equal(A.proxiedAlbumArtUrl(art, 'party'), `/party/api/album-art?url=${encodeURIComponent(art)}`);
    assert.equal(A.proxiedAlbumArtUrl(art, null), art);
    assert.equal(A.proxiedAlbumArtUrl('/x.png', 'party'), '/x.png');
  });
});
