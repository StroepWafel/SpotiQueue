const rateLimit = require('express-rate-limit');

/** Rate-limit guest routes per IP and queue. */
function createSpotifyRouteRateLimit({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message || 'Too many requests. Try again later.' },
    keyGenerator: (req) => `${req.ip}:${req.instanceId || req.params.instanceSlug || 'unknown'}`
  });
}

const spotifySearchLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many searches. Try again shortly.'
});

const spotifyMutateLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many queue requests. Try again shortly.'
});

const spotifyPollLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests. Try again shortly.'
});

const guestVoteLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many votes. Try again shortly.'
});

const guestVotesPollLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests. Try again shortly.'
});

const guestUndoLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many undo requests. Try again shortly.'
});

const fingerprintGenerateLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many requests. Try again shortly.'
});

const fingerprintValidateLimiter = createSpotifyRouteRateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many requests. Try again shortly.'
});

module.exports = {
  createSpotifyRouteRateLimit,
  spotifySearchLimiter,
  spotifyMutateLimiter,
  spotifyPollLimiter,
  guestVoteLimiter,
  guestVotesPollLimiter,
  guestUndoLimiter,
  fingerprintGenerateLimiter,
  fingerprintValidateLimiter
};
