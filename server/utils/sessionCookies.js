const SESSION_COOKIE_NAME = 'spotiqueue.sid';
const ADMIN_SESSION_COOKIE_NAME = 'spotiqueue.admin.sid';
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SESSION_MS = DAY_MS;
const DEFAULT_REMEMBER_DAYS = 30;
const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

function clientIpFromReq(req) {
  return req.ip || req.connection?.remoteAddress || null;
}

function clientUserAgentFromReq(req) {
  const ua = req.get?.('user-agent') || req.headers?.['user-agent'] || null;
  return ua ? String(ua).slice(0, 512) : null;
}

function stampSessionClientMeta(req) {
  if (!req?.session) return;
  const now = Date.now();
  const ip = clientIpFromReq(req);
  const ua = clientUserAgentFromReq(req);
  if (!req.session.createdAt) {
    req.session.createdAt = now;
    req.session.createdIp = ip;
  }
  if (ua) req.session.userAgent = ua;
  req.session.lastSeenAt = now;
  req.session.lastIp = ip;
}

function touchSessionClientMeta(req) {
  if (!req.session?.userId) return;
  const now = Date.now();
  const last = req.session.lastSeenAt;
  if (last && now - last < SESSION_TOUCH_INTERVAL_MS) return;
  stampSessionClientMeta(req);
}

function getRememberDays() {
  const n = parseInt(process.env.SESSION_REMEMBER_DAYS || '', 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_REMEMBER_DAYS;
}

/**
 * Single-origin OSS: host-only cookies only (no Domain attribute).
 * Secure follows the connection. A fixed `secure: true` makes express-session
 * drop Set-Cookie on plain HTTP, which self-hosted installs commonly use.
 */
function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: 'auto',
    path: '/'
  };
}

function clearCookieOptions(res) {
  return { ...getSessionCookieOptions(), secure: !!res.req?.secure };
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, clearCookieOptions(res));
}

function clearAdminSessionCookie(res) {
  res.clearCookie(ADMIN_SESSION_COOKIE_NAME, clearCookieOptions(res));
}

/**
 * Behind a TLS proxy that omits X-Forwarded-Proto, trust an explicit https
 * PUBLIC_ORIGIN for requests addressed to that same host.
 */
function markConfiguredHttpsOrigin(req) {
  if (req.secure || req.headers['x-forwarded-proto']) return;
  const raw = String(process.env.PUBLIC_ORIGIN || '').trim();
  if (!/^https:\/\//i.test(raw)) return;
  try {
    const origin = new URL(raw);
    if (String(req.headers.host || '').toLowerCase() === origin.host.toLowerCase()) {
      req.headers['x-forwarded-proto'] = 'https';
    }
  } catch {
    /* ignore malformed origin */
  }
}

function applySessionLifetime(req, { remember } = {}) {
  const rememberDevice = !!remember;
  req.session.rememberDevice = rememberDevice;
  req.session.cookie.maxAge = rememberDevice
    ? getRememberDays() * DAY_MS
    : DEFAULT_SESSION_MS;
}

async function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    const prev = { ...req.session };
    req.session.regenerate((err) => {
      if (err) return reject(err);
      const keep = new Set([
        'cookie', 'userId', 'userEmail', 'role', 'banned',
        'pendingTotpUserId', 'pendingTotpId', 'pendingTotpAt', 'pendingTotpFailures', 'pendingTotpSecret',
        'pendingWebAuthnUserId', 'pendingWebAuthnAt', 'pendingWebAuthnFailures', 'pendingWebAuthnChallenge',
        'pendingWebAuthnRegChallenge',
        'pendingPasswordResetUserId', 'pendingPasswordResetAt', 'pendingPasswordResetFailures',
        'rememberDevice',
        'userAgent', 'createdIp', 'lastIp', 'createdAt', 'lastSeenAt'
      ]);
      Object.keys(prev).forEach((key) => {
        if (keep.has(key)) return;
        req.session[key] = prev[key];
      });
      resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    if (!req.session) return resolve();
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

/** End sign-ins that are still waiting for a second factor. */
async function destroyPendingChallenges(userId) {
  const { query } = require('../db/pool');
  require('./pendingTotpToken').endPendingTotpChallenges(userId);
  await query(
    `DELETE FROM sessions WHERE sess::jsonb->>'userId' IS NULL
     AND (sess::jsonb->>'pendingTotpUserId' = $1 OR sess::jsonb->>'pendingWebAuthnUserId' = $1)`,
    [String(userId)]
  );
}

async function destroyUserSessions(userId) {
  const { query } = require('../db/pool');
  await destroyPendingChallenges(userId);
  await query(`DELETE FROM sessions WHERE sess::jsonb->>'userId' = $1`, [String(userId)]);
}

async function listUserSessions(userId) {
  const { query } = require('../db/pool');
  const { rows } = await query(
    `SELECT sid, sess, expire FROM sessions
     WHERE sess::jsonb->>'userId' = $1 AND expire > NOW()`,
    [String(userId)]
  );
  return rows.map((row) => ({
    sid: row.sid,
    sess: typeof row.sess === 'string' ? JSON.parse(row.sess) : row.sess,
    expire: row.expire
  }));
}

async function destroyUserSessionBySid(userId, sid) {
  const { query } = require('../db/pool');
  const result = await query(
    `DELETE FROM sessions WHERE sid = $1 AND sess::jsonb->>'userId' = $2`,
    [String(sid), String(userId)]
  );
  return (result.rowCount || 0) > 0;
}

async function destroyOtherUserSessions(userId, keepSid) {
  const { query } = require('../db/pool');
  const id = String(userId);
  if (keepSid) {
    await destroyPendingChallenges(id);
    await query(
      `DELETE FROM sessions WHERE sess::jsonb->>'userId' = $1 AND sid <> $2`,
      [id, String(keepSid)]
    );
    return;
  }
  await destroyUserSessions(id);
}

function loadUserSession(req, user) {
  req.session.userId = user.id;
  req.session.userEmail = user.email;
  req.session.role = user.role;
  req.session.banned = !!user.banned_at;
  delete req.session.pendingTotpUserId;
  delete req.session.pendingTotpId;
  delete req.session.pendingTotpAt;
  delete req.session.pendingTotpFailures;
  delete req.session.pendingWebAuthnUserId;
  delete req.session.pendingWebAuthnAt;
  delete req.session.pendingWebAuthnFailures;
  delete req.session.pendingWebAuthnChallenge;
  delete req.session.pendingPasswordResetUserId;
  stampSessionClientMeta(req);
}

async function beginTotpChallenge(req, userId, { remember } = {}) {
  const rememberFlag = remember ?? !!req.session.rememberDevice;
  await regenerateSession(req);
  req.session.pendingTotpUserId = userId;
  req.session.pendingTotpAt = Date.now();
  req.session.pendingTotpFailures = 0;
  req.session.rememberDevice = !!rememberFlag;
  req.session.cookie.maxAge = 10 * 60 * 1000;
  const { createPendingTotpToken, verifyPendingTotpToken } = require('./pendingTotpToken');
  const token = createPendingTotpToken(userId, { remember: rememberFlag });
  req.session.pendingTotpId = verifyPendingTotpToken(token).id;
  await saveSession(req);
  return token;
}

async function beginWebAuthnChallenge(req, userId, { remember } = {}) {
  const rememberFlag = remember ?? !!req.session.rememberDevice;
  await regenerateSession(req);
  req.session.pendingWebAuthnUserId = userId;
  req.session.pendingWebAuthnAt = Date.now();
  req.session.pendingWebAuthnFailures = 0;
  req.session.rememberDevice = !!rememberFlag;
  req.session.cookie.maxAge = 10 * 60 * 1000;
  await saveSession(req);
}

const TOTP_CHALLENGE_TTL_MS = 10 * 60 * 1000;
const TOTP_MAX_FAILURES = 8;
const WEBAUTHN_CHALLENGE_TTL_MS = 10 * 60 * 1000;
const WEBAUTHN_MAX_FAILURES = 8;

function isPendingTotpFresh(req) {
  if (!req.session?.pendingTotpUserId) return false;
  const at = req.session.pendingTotpAt;
  if (!at || Date.now() - at > TOTP_CHALLENGE_TTL_MS) return false;
  if ((req.session.pendingTotpFailures || 0) >= TOTP_MAX_FAILURES) return false;
  return true;
}

function clearWebAuthnChallenge(req) {
  delete req.session.pendingWebAuthnUserId;
  delete req.session.pendingWebAuthnAt;
  delete req.session.pendingWebAuthnFailures;
  delete req.session.pendingWebAuthnChallenge;
}

/** Throw 401 for an expired challenge and 429 for an exhausted one. */
function assertWebAuthnChallengeFresh(req) {
  const at = req.session?.pendingWebAuthnAt;
  let err = null;
  if (!req.session?.pendingWebAuthnUserId || !at || Date.now() - at > WEBAUTHN_CHALLENGE_TTL_MS) {
    err = new Error('Security key challenge expired. Log in again.');
    err.status = 401;
  } else if ((req.session.pendingWebAuthnFailures || 0) >= WEBAUTHN_MAX_FAILURES) {
    err = new Error('Too many failed security key attempts. Log in again.');
    err.status = 429;
  }
  if (err) {
    err.code = 'challenge_expired';
    if (req.session) clearWebAuthnChallenge(req);
    throw err;
  }
}

module.exports = {
  SESSION_COOKIE_NAME,
  ADMIN_SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  markConfiguredHttpsOrigin,
  clearSessionCookie,
  clearAdminSessionCookie,
  regenerateSession,
  saveSession,
  destroyUserSessions,
  listUserSessions,
  destroyUserSessionBySid,
  destroyOtherUserSessions,
  stampSessionClientMeta,
  touchSessionClientMeta,
  loadUserSession,
  beginTotpChallenge,
  beginWebAuthnChallenge,
  applySessionLifetime,
  getRememberDays,
  isPendingTotpFresh,
  assertWebAuthnChallengeFresh,
  clearWebAuthnChallenge,
  TOTP_CHALLENGE_TTL_MS,
  TOTP_MAX_FAILURES,
  WEBAUTHN_CHALLENGE_TTL_MS,
  WEBAUTHN_MAX_FAILURES
};