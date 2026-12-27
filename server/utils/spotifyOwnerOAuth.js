const axios = require('axios');
const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { encrypt } = require('./encryption');
const { clearTokenCache } = require('./spotify');
const { resolveSpotifyAppCredentials } = require('./spotifyAppCredentials');
const { getSpotifyAccountRedirectUri, getSpotifyAccountRedirect, getInstanceAdminUrl, getAccountOrigin, getPublicOrigin, isSpotifyLoopbackHost } = require('./domains');
const { isHardenedRuntime } = require('./runtime');
const { hashBinderToken } = require('./guestOAuthState');
const logger = require('./logger');

const STATE_TTL_MINUTES = 15;
const SPOTIFY_OAUTH_BINDER_COOKIE = 'spotify_oauth_binder';

function setSpotifyOAuthBinderCookie(res, rawToken) {
  res.cookie(SPOTIFY_OAUTH_BINDER_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!res.req?.secure,
    path: '/',
    maxAge: STATE_TTL_MINUTES * 60 * 1000
  });
}

function clearSpotifyOAuthBinderCookie(res) {
  res.clearCookie(SPOTIFY_OAUTH_BINDER_COOKIE, { path: '/' });
}

function readSpotifyOAuthBinderCookie(req) {
  const raw = req.cookies?.[SPOTIFY_OAUTH_BINDER_COOKIE];
  return raw && typeof raw === 'string' ? raw.trim() : '';
}

function verifySpotifyOAuthCompletionAuth(req, instance) {
  const sessionUserId = req.session?.userId;
  if (sessionUserId && sessionUserId !== instance.owner_user_id) return { ok: false, reason: 'owner_session_mismatch' };
  if (sessionUserId && sessionUserId === instance.owner_user_id) return { ok: true };
  if (isHardenedRuntime()) return { ok: false, reason: 'owner_session_required' };
  const expected = instance.spotify_oauth_binder_hash;
  const binderRaw = readSpotifyOAuthBinderCookie(req);
  if (!expected || !binderRaw) return { ok: false, reason: 'binder_required' };
  if (hashBinderToken(binderRaw) !== expected) return { ok: false, reason: 'binder_mismatch' };
  return { ok: true };
}

/**
 * Cookies set on PUBLIC_ORIGIN are not sent to the 127.0.0.1 callback, so an
 * unauthenticated loopback callback is handed back to PUBLIC_ORIGIN.
 */
function loopbackHandoffUrl(req, redirectUri, origin = getPublicOrigin()) {
  if (req.session?.userId || readSpotifyOAuthBinderCookie(req) || req.query?.handoff) return null;
  let callback;
  let site;
  try {
    callback = new URL(redirectUri);
    site = new URL(origin);
  } catch {
    return null;
  }
  if (callback.protocol !== 'http:' || !isSpotifyLoopbackHost(callback.hostname)) return null;
  if (site.host === callback.host) return null;
  if (String(req.get?.('host') || '').toLowerCase() !== callback.host) return null;
  const params = new URLSearchParams({ handoff: '1' });
  for (const key of ['code', 'state', 'error']) {
    if (typeof req.query?.[key] === 'string') params.set(key, req.query[key]);
  }
  return `${site.origin}/api/platform/account/spotify/callback?${params}`;
}

function redirectSpotifyOAuthError(res, req, { error, slug } = {}) {
  clearSpotifyOAuthBinderCookie(res);
  const ret = req?.session?.spotifyOAuthReturn;
  if (req?.session) delete req.session.spotifyOAuthReturn;
  const adminSlug = slug || ret?.slug;
  const params = new URLSearchParams({ p: 'spotify', error: error || 'spotify_auth_failed' });
  if (adminSlug) return res.redirect(`${getInstanceAdminUrl(adminSlug)}?${params}`);
  return res.redirect(`${getAccountOrigin()}/settings?${params}`);
}

async function startInstanceSpotifyAuthorize(instance, req, opts = {}) {
  const app = await resolveSpotifyAppCredentials(instance);
  if (!app.clientId || !app.clientSecret) {
    const err = new Error(app.requireByo ? 'Spotify client ID not configured' : 'Platform Spotify credentials are not configured');
    err.status = 400;
    throw err;
  }
  const { redirectUri, fallbackFrom } = await getSpotifyAccountRedirect();
  const scopes = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
  const state = crypto.randomBytes(24).toString('hex');
  let binderHash = null;
  if (req?.session?.userId === instance.owner_user_id) {
    const binderRaw = crypto.randomBytes(32).toString('hex');
    binderHash = hashBinderToken(binderRaw);
    if (opts.res) setSpotifyOAuthBinderCookie(opts.res, binderRaw);
  }
  await query(
    `UPDATE instances SET spotify_oauth_state = $2, spotify_oauth_binder_hash = $3, spotify_oauth_state_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [instance.id, state, binderHash]
  );
  if (req?.session) req.session.spotifyOAuthReturn = { type: 'admin', slug: instance.slug };
  const authUrl =
    `https://accounts.spotify.com/authorize?client_id=${encodeURIComponent(app.clientId)}` +
    `&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(scopes)}&state=${encodeURIComponent(state)}&show_dialog=true`;
  return { authUrl, redirectUri, redirectFallbackFrom: fallbackFrom, requireByo: app.requireByo };
}

async function completeInstanceSpotifyCallback(req, res) {
  const { code, error, state } = req.query;
  let slug = null;
  try {
    const redirectUri = await getSpotifyAccountRedirectUri();
    const handoff = loopbackHandoffUrl(req, redirectUri);
    if (handoff) return res.redirect(handoff);

    if (error || typeof code !== 'string' || !code || typeof state !== 'string' || !state) {
      logger.warn('instance_spotify_oauth_failed', { ...logger.requestFields(req), reason: error ? 'oauth_error' : 'missing_code_or_state' });
      const reason = typeof error === 'string' && /^[a-z_]{1,64}$/.test(error) ? error : 'spotify_auth_failed';
      return redirectSpotifyOAuthError(res, req, { error: reason });
    }

    const instance = await queryOne(
      `SELECT * FROM instances WHERE spotify_oauth_state = $1 AND spotify_oauth_state_at > NOW() - INTERVAL '15 minutes'`,
      [state]
    );
    if (!instance) {
      logger.warn('instance_spotify_oauth_failed', { ...logger.requestFields(req), reason: 'invalid_or_expired_state' });
      return redirectSpotifyOAuthError(res, req, { error: 'spotify_auth_invalid' });
    }
    slug = instance.slug;

    const auth = verifySpotifyOAuthCompletionAuth(req, instance);
    if (!auth.ok) {
      logger.warn('instance_spotify_oauth_failed', { ...logger.requestFields(req), reason: auth.reason, instanceId: instance.id });
      return redirectSpotifyOAuthError(res, req, { error: 'spotify_owner_required', slug });
    }

    const app = await resolveSpotifyAppCredentials(instance);
    if (!app.clientId || !app.clientSecret) {
      return redirectSpotifyOAuthError(res, req, { error: 'spotify_credentials_missing', slug });
    }

    const authHeader = Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64');
    const tokenResponse = await axios.post(
      'https://accounts.spotify.com/api/token',
      new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${authHeader}` } }
    );
    const userResponse = await axios.get('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${tokenResponse.data.access_token}` }
    });
    const displayName =
      typeof userResponse.data.display_name === 'string' && userResponse.data.display_name.trim()
        ? userResponse.data.display_name.trim()
        : null;
    await query(
      `UPDATE instances SET spotify_refresh_token_enc = $2, spotify_user_id = $3, spotify_display_name = $4,
        spotify_oauth_state = NULL, spotify_oauth_state_at = NULL, spotify_oauth_binder_hash = NULL, updated_at = NOW()
       WHERE id = $1`,
      [instance.id, encrypt(tokenResponse.data.refresh_token), userResponse.data.id, displayName]
    );
    clearSpotifyOAuthBinderCookie(res);
    clearTokenCache(instance.id);
    if (req.session) delete req.session.spotifyOAuthReturn;
    logger.info('instance_spotify_connected', { ...logger.requestFields(req), instanceId: instance.id, spotifyUserId: userResponse.data.id });
    return res.redirect(`${getInstanceAdminUrl(instance.slug)}?p=spotify&connected=1`);
  } catch (err) {
    logger.error('instance_spotify_oauth_failed', { ...logger.requestFields(req), ...logger.errorFields(err) });
    return redirectSpotifyOAuthError(res, req, { error: 'spotify_connection_failed', slug });
  }
}

module.exports = { startInstanceSpotifyAuthorize, completeInstanceSpotifyCallback, verifySpotifyOAuthCompletionAuth, loopbackHandoffUrl };
