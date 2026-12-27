const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { applyOptimisticSkipOverlay } = require('../utils/localQueue');

describe('applyOptimisticSkipOverlay', () => {
  it('promotes handed_off row to now playing and removes it from the queue', () => {
    const payload = {
      currently_playing: {
        id: 'old-track',
        name: 'Old song',
        source: 'spotiqueue',
        queue_item_id: 'qi-old'
      },
      queue: [
        {
          id: 'next-track',
          name: 'Next song',
          queue_item_id: 'qi-next',
          source: 'spotiqueue',
          status: 'handed_off',
          position: 1
        },
        {
          id: 'later-track',
          name: 'Later',
          queue_item_id: 'qi-later',
          source: 'spotiqueue',
          status: 'pending',
          position: 2
        }
      ],
      spotiqueue_count: 2
    };

    const next = applyOptimisticSkipOverlay(payload, {
      handedOffRow: {
        id: 'qi-next',
        track_id: 'next-track',
        track_name: 'Next song',
        artist_name: 'Artist',
        album_art: 'art.png',
        duration_ms: 180000,
        track_uri: 'spotify:track:next',
        status: 'handed_off'
      },
      skippedTrackId: 'old-track'
    });

    assert.equal(next.currently_playing.id, 'next-track');
    assert.equal(next.currently_playing._optimistic, true);
    assert.equal(next.currently_playing.starting_soon, true);
    assert.equal(next.queue.length, 1);
    assert.equal(next.queue[0].queue_item_id, 'qi-later');
    assert.equal(next.queue[0].position, 1);
    assert.equal(next.optimistic_skip, true);
  });

  it('advances to the first queue row when Spotify still reports the skipped track', () => {
    const payload = {
      currently_playing: {
        id: 'spotify-track',
        name: 'Spotify filler',
        source: 'spotify'
      },
      queue: [
        {
          id: 'native-next',
          name: 'Native next',
          source: 'spotify',
          position: 1
        }
      ],
      spotiqueue_count: 0
    };

    const next = applyOptimisticSkipOverlay(payload, {
      skippedTrackId: 'spotify-track'
    });

    assert.equal(next.currently_playing.id, 'native-next');
    assert.equal(next.currently_playing._optimistic, true);
    assert.equal(next.queue.length, 0);
  });
});
