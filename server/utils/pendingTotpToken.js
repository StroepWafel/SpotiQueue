const crypto = require('crypto');
const { TOTP_CHALLENGE_TTL_MS, TOTP_MAX_FAILURES, isPendingTotpFresh } = require('./sessionCookies');

let ephemeralDevSigningSecret = null;

function resolveSigningSecret() {
  const { isHardenedRuntime, allowInsecureDev } = require('./runtime');
  const secret = process.env.SESSION_SECRET;
  if (isHardenedRuntime() && !secret) throw new Error('SESSION_SECRET is required');
  if (!secret && !allowInsecureDev()) throw new Error('SESSION_SECRET is required');
  if (secret) return secret;
  if (!ephemeralDevSigningSecret) ephemeralDevSigningSecret = crypto.randomBytes(48).toString('hex');
  return ephemeralDevSigningSecret;
}

function createPendingTotpToken(userId, scope) {
  const issuedAt = Date.now();
  const payload = `${scope}:${String(userId)}:${issuedAt}`;
  const sig = crypto.createHmac('sha256', resolveSigningSecret()).update(payload).digest('base64url');
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${sig}`;
}

function verifyPendingTotpToken(token, scope) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  let payload;
  try {
    payload = Buffer.from(body, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expected = crypto.createHmac('sha256', resolveSigningSecret()).update(payload).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const [tokenScope, userId, issuedAtRaw] = payload.split(':');
  if (tokenScope !== scope || !userId) return null;
  const issuedAt = Number(issuedAtRaw);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > TOTP_CHALLENGE_TTL_MS) return null;
  return { userId, issuedAt };
}

function resolvePendingTotpChallenge(req, scope) {
  const parsedToken = verifyPendingTotpToken(req.body?.totpChallenge, scope);
  if (isPendingTotpFresh(req)) {
    return {
      ok: true,
      userId: req.session.pendingTotpUserId,
      recordFailure: () => { req.session.pendingTotpFailures = (req.session.pendingTotpFailures || 0) + 1; },
      getFailures: () => req.session.pendingTotpFailures || 0,
      clearChallenge: () => {
        delete req.session.pendingTotpUserId;
        delete req.session.pendingTotpAt;
        delete req.session.pendingTotpFailures;
      },
      maxFailures: TOTP_MAX_FAILURES
    };
  }
  if (parsedToken) {
    return {
      ok: true,
      userId: parsedToken.userId,
      recordFailure: () => {},
      getFailures: () => 0,
      clearChallenge: () => {},
      maxFailures: TOTP_MAX_FAILURES
    };
  }
  return { ok: false, status: 401, error: '2FA challenge expired. Log in again.' };
}

module.exports = { createPendingTotpToken, resolvePendingTotpChallenge, isPendingTotpFresh };