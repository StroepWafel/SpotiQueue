const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let shouldAcceptNowPlayingPoll, shouldUpdateNowPlayingFetchedAt, isPredictionLatchExpired, PREDICTION_LATCH_TIMEOUT_MS;
require('node:test').before(async () => {
  ({ shouldAcceptNowPlayingPoll, shouldUpdateNowPlayingFetchedAt, isPredictionLatchExpired, PREDICTION_LATCH_TIMEOUT_MS } = await loadEsm('client/src/lib/playbackPrediction.js'));
});

describe('playbackPrediction latch helpers', () => {
  const latch = {
    latchedFromId: 'track-a',
    latchedToId: 'track-b',
    latchedAt: Date.now()
  };

  it('rejects stale poll for latched-from track id', () => {
    const result = shouldAcceptNowPlayingPoll({ id: 'track-a', name: 'A' }, latch);
    assert.equal(result.accept, false);
    assert.equal(result.clearLatch, false);
  });

  it('accepts poll when server confirms latched-to track id', () => {
    const result = shouldAcceptNowPlayingPoll({ id: 'track-b', name: 'B' }, latch);
    assert.equal(result.accept, true);
    assert.equal(result.clearLatch, true);
  });

  it('accepts poll for unrelated track and clears latch', () => {
    const result = shouldAcceptNowPlayingPoll({ id: 'track-c', name: 'C' }, latch);
    assert.equal(result.accept, true);
    assert.equal(result.clearLatch, true);
  });

  it('expires latch after timeout', () => {
    const old = {
      ...latch,
      latchedAt: Date.now() - PREDICTION_LATCH_TIMEOUT_MS - 1
    };
    assert.equal(isPredictionLatchExpired(old), true);
    const result = shouldAcceptNowPlayingPoll({ id: 'track-a', name: 'A' }, old);
    assert.equal(result.accept, true);
  });

  it('updates fetchedAt on id, play state, read time, or progress_ms change', () => {
    const prev = { id: 'x', progress_ms: 1000, progress_read_at: 100, is_playing: true };
    assert.equal(
      shouldUpdateNowPlayingFetchedAt(prev, { id: 'y', progress_ms: 1000, progress_read_at: 100, is_playing: true }),
      true
    );
    assert.equal(
      shouldUpdateNowPlayingFetchedAt(prev, { id: 'x', progress_ms: 1100, progress_read_at: 100, is_playing: true }),
      true
    );
    assert.equal(
      shouldUpdateNowPlayingFetchedAt(prev, { id: 'x', progress_ms: 1000, progress_read_at: 200, is_playing: true }),
      true
    );
    assert.equal(
      shouldUpdateNowPlayingFetchedAt(prev, { id: 'x', progress_ms: 1000, progress_read_at: 100, is_playing: false }),
      true
    );
    assert.equal(
      shouldUpdateNowPlayingFetchedAt(prev, { id: 'x', progress_ms: 1000, progress_read_at: 100, is_playing: true }),
      false
    );
  });
});
