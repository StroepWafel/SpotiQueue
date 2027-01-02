/**
 * Spotify Web API quota is per Developer app (client id) in a rolling ~30s window.
 * One set of app credentials is shared across queues, so budget must be app-scoped.
 */

const WINDOW_MS = 30_000;
const DEFAULT_MAX_CALLS = 20;

const callTimestamps = new Map(); // clientId -> number[] (epoch ms)
const blockedUntil = new Map(); // clientId -> epoch ms (after 429)
const DEFAULT_429_BACKOFF_MS = 30_000;

function maxCallsPerWindow() {
  const n = parseInt(process.env.SPOTIFY_API_MAX_CALLS_PER_30S || '', 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_CALLS;
}

function pruneWindow(timestamps, now) {
  const cutoff = now - WINDOW_MS;
  while (timestamps.length && timestamps[0] < cutoff) {
    timestamps.shift();
  }
}

function isAppBlocked(clientId) {
  if (!clientId) return false;
  return Date.now() < (blockedUntil.get(clientId) || 0);
}

function countInWindow(clientId) {
  if (!clientId) return 0;
  const now = Date.now();
  const ts = callTimestamps.get(clientId) || [];
  pruneWindow(ts, now);
  callTimestamps.set(clientId, ts);
  return ts.length;
}

/** True when we should skip a live Spotify call and serve cache instead. */
function isAppBudgetExhausted(clientId) {
  if (!clientId) return false;
  if (isAppBlocked(clientId)) return true;
  return countInWindow(clientId) >= maxCallsPerWindow();
}

function recordAppApiCall(clientId) {
  if (!clientId) return;
  const now = Date.now();
  let ts = callTimestamps.get(clientId);
  if (!ts) {
    ts = [];
    callTimestamps.set(clientId, ts);
  }
  pruneWindow(ts, now);
  ts.push(now);
}

function noteAppRateLimited(clientId, error) {
  if (!clientId) return;
  const header = error?.response?.headers?.['retry-after'];
  let backoffMs = DEFAULT_429_BACKOFF_MS;
  if (header) {
    const asInt = parseInt(header, 10);
    if (Number.isFinite(asInt) && asInt > 0) {
      backoffMs = Math.min(Math.max(asInt * 1000, 5_000), 120_000);
    }
  }
  blockedUntil.set(clientId, Date.now() + backoffMs);
  return { backoffMs, until: blockedUntil.get(clientId) };
}

function clearAppRateLimit(clientId) {
  if (!clientId) return;
  callTimestamps.delete(clientId);
  blockedUntil.delete(clientId);
}

function appBudgetSnapshot(clientId) {
  if (!clientId) return null;
  return {
    windowMs: WINDOW_MS,
    maxCalls: maxCallsPerWindow(),
    used: countInWindow(clientId),
    blockedUntil: blockedUntil.get(clientId) || null
  };
}

module.exports = {
  WINDOW_MS,
  maxCallsPerWindow,
  isAppBlocked,
  isAppBudgetExhausted,
  recordAppApiCall,
  noteAppRateLimited,
  clearAppRateLimit,
  appBudgetSnapshot
};
