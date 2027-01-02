const express = require('express');
const { getNowPlaying, getQueue } = require('../utils/spotify');
const { getLyrics } = require('../utils/lyrics');
const { spotifyPollLimiter } = require('../middleware/platformSpotifyRateLimit');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });
const lyricsCache = new Map();
const lyricsFailureCache = new Map();
const LYRICS_RETRY_AFTER_MS = 5 * 60 * 1000;
/** Don't hit Spotify queue on every now-playing poll just to prefetch lyrics. */
const lyricsQueuePrefetchAt = new Map();
const LYRICS_QUEUE_PREFETCH_TTL_MS = 30_000;

function ensureLyricsFetch(track, cacheKey) {
  if (!track || !cacheKey) return;
  if (lyricsCache.has(cacheKey)) return;
  const failedAt = lyricsFailureCache.get(cacheKey);
  if (failedAt && Date.now() - failedAt < LYRICS_RETRY_AFTER_MS) return;

  getLyrics(track.name, track.artists, track.id)
    .then((lyrics) => {
      if (lyrics) {
        lyricsCache.set(cacheKey, lyrics);
        lyricsFailureCache.delete(cacheKey);
      } else {
        lyricsFailureCache.set(cacheKey, Date.now());
      }
    })
    .catch(() => {
      lyricsFailureCache.set(cacheKey, Date.now());
    });
}

function maybePrefetchUpcomingLyrics(instance) {
  const last = lyricsQueuePrefetchAt.get(instance.id) || 0;
  if (Date.now() - last < LYRICS_QUEUE_PREFETCH_TTL_MS) return;
  lyricsQueuePrefetchAt.set(instance.id, Date.now());

  getQueue(instance)
    .then(({ queue }) => {
      if (queue?.length > 0) {
        for (let i = 0; i < Math.min(queue.length, 2); i++) {
          ensureLyricsFetch(queue[i], `${instance.id}:${queue[i].id}`);
        }
      }
    })
    .catch(() => {
      // non-critical
    });
}

router.get('/', spotifyPollLimiter, async (req, res) => {
  try {
    const instance = req.instance;
    const nowPlaying = await getNowPlaying(instance);

    if (nowPlaying) {
      const cacheKey = `${instance.id}:${nowPlaying.id}`;
      if (lyricsCache.has(cacheKey)) {
        nowPlaying.lyrics = lyricsCache.get(cacheKey);
      } else {
        ensureLyricsFetch(nowPlaying, cacheKey);
      }
    }

    maybePrefetchUpcomingLyrics(instance);

    res.json({ track: nowPlaying, server_time: Date.now() });
  } catch (error) {
    logger.error('now_playing_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.json({ track: null, server_time: Date.now() });
  }
});

module.exports = router;
