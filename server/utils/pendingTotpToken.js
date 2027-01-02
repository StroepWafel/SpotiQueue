const crypto = require('crypto');
const { TOTP_CHALLENGE_TTL_MS, TOTP_MAX_FAILURES, isPendingTotpFresh } = require('./sessionCookies');

const SCOPE = 'platform';
let ephemeralSecret = null;
/** Live challenges by id. Failures and completion apply to the session and the token alike. */
const challenges = new Map();

function signingSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (!ephemeralSecret) ephemeralSecret = crypto.randomBytes(48).toString('hex');
  return ephemeralSecret;
}

function sign(payload) {
  return crypto.createHmac('sha256', signingSecret()).update(payload).digest('base64url');
}

function prune(now = Date.now()) {
  for (const [id, entry] of challenges) {
    if (now - entry.issuedAt > TOTP_CHALLENGE_TTL_MS) challenges.delete(id);
  }
}

function encode(userId, issuedAt, id) {
  const payload = `${SCOPE}:${userId}:${issuedAt}:${id}`;
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${sign(payload)}`;
}

function createPendingTotpToken(userId, { remember = false } = {}) {
  const issuedAt = Date.now();
  prune(issuedAt);
  const id = crypto.randomBytes(12).toString('hex');
  challenges.set(id, { userId: String(userId), issuedAt, remember: !!remember, failures: 0 });
  return encode(userId, issuedAt, id);
}

function verifyPendingTotpToken(token) {
  if (!token || typeof token !== 'string' || token.length > 512) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = Buffer.from(token.slice(0, dot), 'base64url').toString('utf8');
  const sig = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(payload));
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) return null;
  const [scope, userId, issuedAtRaw, id] = payload.split(':');
  const issuedAt = Number(issuedAtRaw);
  if (scope !== SCOPE || !userId || !id || !Number.isFinite(issuedAt)) return null;
  if (Date.now() - issuedAt > TOTP_CHALLENGE_TTL_MS) return null;
  const entry = challenges.get(id);
  if (!entry || entry.userId !== userId || entry.issuedAt !== issuedAt) return null;
  return { id, entry };
}

function clearPendingTotpSession(req) {
  if (!req.session) return;
  if (req.session.pendingTotpId) challenges.delete(req.session.pendingTotpId);
  delete req.session.pendingTotpUserId;
  delete req.session.pendingTotpAt;
  delete req.session.pendingTotpFailures;
  delete req.session.pendingTotpId;
}

/** The token for the challenge held in this session, if any. */
function sessionTotpToken(req) {
  const id = req.session?.pendingTotpId;
  const entry = id && challenges.get(id);
  return entry ? encode(entry.userId, entry.issuedAt, id) : null;
}

/**
 * Resolve the pending TOTP user from the session or the signed token.
 * The token covers browsers that drop the session cookie between login steps.
 */
function resolvePendingTotpChallenge(req) {
  const parsed = verifyPendingTotpToken(req.body?.totpChallenge);
  let id = null;
  if (isPendingTotpFresh(req) && challenges.has(req.session.pendingTotpId)) {
    id = req.session.pendingTotpId;
    if (parsed && parsed.entry.userId !== challenges.get(id).userId) id = parsed.id;
  } else if (parsed) {
    id = parsed.id;
  }
  if (!id) {
    clearPendingTotpSession(req);
    return { ok: false, status: 401, error: '2FA challenge expired. Log in again.' };
  }
  const entry = challenges.get(id);
  return {
    ok: true,
    userId: entry.userId,
    remember: entry.remember,
    recordFailure() {
      entry.failures += 1;
      if (req.session?.pendingTotpId === id) req.session.pendingTotpFailures = entry.failures;
      if (entry.failures < TOTP_MAX_FAILURES) return false;
      challenges.delete(id);
      clearPendingTotpSession(req);
      return true;
    },
    consume() {
      const live = challenges.delete(id);
      clearPendingTotpSession(req);
      return live;
    }
  };
}

function endPendingTotpChallenges(userId) {
  for (const [id, entry] of challenges) {
    if (entry.userId === String(userId)) challenges.delete(id);
  }
}

module.exports = {
  endPendingTotpChallenges,
  createPendingTotpToken,
  verifyPendingTotpToken,
  resolvePendingTotpChallenge,
  sessionTotpToken,
  clearPendingTotpSession
};
