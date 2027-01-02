const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { getApiOrigin, safeInstanceReturnTo, resolveSafeClientNext } = require('./domains');
const { hashBinderToken } = require('./guestOAuthState');

const STATE_TTL_MINUTES = 15;
const PROVIDERS = ['google', 'github', 'discord'];

/** The single callback each provider uses for every queue and for account sign-in. */
async function getOAuthRedirectUri(provider) {
  if (!PROVIDERS.includes(provider)) throw new Error(`Unknown OAuth provider: ${provider}`);
  const { getResolvedPlatformSetting } = require('./platformSettings');
  const override = String((await getResolvedPlatformSetting(`${provider}_redirect_uri`)) || '').trim();
  return override || `${getApiOrigin()}/api/oauth/${provider}/callback`;
}

function binderCookie(provider) {
  return `spotiqueue_${provider}_oauth`;
}

function cookieOptions(res) {
  return { httpOnly: true, sameSite: 'lax', secure: !!res.req?.secure, path: '/' };
}

async function createOAuthState(res, { provider, flow, instanceId = null, instanceSlug, returnTo, fingerprintId, remember, userId = null }) {
  const state = crypto.randomBytes(24).toString('hex');
  const binder = crypto.randomBytes(32).toString('hex');
  const redirectUri = await getOAuthRedirectUri(provider);
  let target = null;
  if (flow === 'guest') target = safeInstanceReturnTo(returnTo, instanceSlug).split(/[?#]/)[0];
  else if (flow === 'account') target = resolveSafeClientNext(returnTo);

  await query(`DELETE FROM oauth_states WHERE created_at < NOW() - ($1::int * INTERVAL '1 minute')`, [STATE_TTL_MINUTES]);
  await query(
    `INSERT INTO oauth_states (state, provider, flow, instance_id, return_to, fingerprint_id, remember, redirect_uri, binder_token_hash, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [state, provider, flow, instanceId, target, fingerprintId || null, !!remember, redirectUri, hashBinderToken(binder), userId]
  );
  res.cookie(binderCookie(provider), binder, { ...cookieOptions(res), maxAge: STATE_TTL_MINUTES * 60 * 1000 });
  return { state, redirectUri };
}

/** Consume a state once. It only counts when the browser that started the flow returns. */
async function consumeOAuthState(req, res, provider) {
  const state = req.query.state;
  const binder = req.cookies?.[binderCookie(provider)];
  res.clearCookie(binderCookie(provider), cookieOptions(res));
  if (typeof state !== 'string' || !/^[a-f0-9]{48}$/.test(state)) return null;

  const row = await queryOne(
    `DELETE FROM oauth_states
     WHERE state = $1 AND provider = $2 AND created_at > NOW() - ($3::int * INTERVAL '1 minute')
     RETURNING *`,
    [state, provider, STATE_TTL_MINUTES]
  );
  if (!row || typeof binder !== 'string' || !binder) return null;
  const provided = Buffer.from(hashBinderToken(binder));
  const expected = Buffer.from(row.binder_token_hash);
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) return null;
  return row;
}

module.exports = { getOAuthRedirectUri, createOAuthState, consumeOAuthState };
