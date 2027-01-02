const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let buildPlaybackAnchorFromServer, getExtrapolatedProgressMs, applyPlaybackPoll;
require('node:test').before(async () => {
  ({ buildPlaybackAnchorFromServer, getExtrapolatedProgressMs, applyPlaybackPoll } = await loadEsm('admin/src/lib/playbackProgress.js'));
});

describe('playbackProgress extrapolation', () => {
  it('advances cached reads using server elapsed between read and response', () => {
    const readAt = 1_000_000;
    const serverTime = 1_004_000;
    const clientReceivedAt = 1_004_120;
    const track = {
      progress_ms: 36_000,
      progress_read_at: readAt,
      duration_ms: 180_000,
      is_playing: true
    };
    const anchor = buildPlaybackAnchorFromServer(track, serverTime, clientReceivedAt);
    assert.equal(anchor.baseProgressMs, 40_120);
  });

  it('uses client-local anchor for ticks after receive', () => {
    const track = {
      progress_ms: 10_000,
      progress_read_at: 1000,
      duration_ms: 180_000,
      is_playing: true
    };
    const anchor = buildPlaybackAnchorFromServer(track, 1500, 1700);
    assert.equal(anchor.baseProgressMs, 10_700);
    assert.equal(anchor.baseProgressMs + (2500 - anchor.clientReceivedAt), 11_500);
  });

  it('rejects stale polls that fall behind local extrapolation', () => {
    const prevTrack = {
      id: 'a',
      progress_ms: 38_000,
      progress_read_at: 10_000,
      duration_ms: 180_000,
      is_playing: true
    };
    const staleTrack = {
      id: 'a',
      progress_ms: 36_000,
      progress_read_at: 10_000,
      duration_ms: 180_000,
      is_playing: true
    };
    const prevAnchor = buildPlaybackAnchorFromServer(prevTrack, 15_000, 15_100);
    const stale = applyPlaybackPoll(prevTrack, staleTrack, prevAnchor, 19_000, 19_100);
    assert.equal(stale.updated, false);
    assert.equal(stale.anchor, prevAnchor);
  });

  it('does not extrapolate while paused', () => {
    const track = {
      progress_ms: 45_000,
      progress_read_at: 1000,
      duration_ms: 180_000,
      is_playing: false
    };
    assert.equal(
      getExtrapolatedProgressMs(track, buildPlaybackAnchorFromServer(track, 6000, 6200)),
      45_000
    );
  });
});
