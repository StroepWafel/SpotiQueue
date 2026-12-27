const axios = require('axios');
const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { encrypt } = require('./encryption');
const { clearTokenCache } = require('./spotify');
const { resolveSpotifyAppCredentials } = require('./spotifyAppCredentials');
const { getSpotifyAccountRedirectUri, getSpotifyAccountRedirect, getInstanceAdminUrl, getAccountOrigin } = require('./domains');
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
  if (req?.session) req.session.spotifyOAuthReturn = { slug: instance.slug };
  const authUrl =
    `https://accounts.spotify.com/authorize?client_id=${encodeURIComponent(app.clientId)}` +
    `&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(scopes)}&state=${encodeURIComponent(state)}&show_dialog=true`;
  return { authUrl, redirectUri, redirectFallbackFrom: fallbackFrom, requireByo: app.requireByo };
}

async function completeInstanceSpotifyCallback(req, res) {
  const { code, error, state } = req.query;
  if (error || !code || !state) {
    return res.redirect(`${getAccountOrigin()}?error=spotify_auth_failed`);
  }
  try {
    const instance = await queryOne(
      `SELECT * FROM instances WHERE spotify_oauth_state = $1 AND spotify_oauth_state_at > NOW() - INTERVAL '15 minutes'`,
      [state]
    );
    if (!instance) {
      return res.redirect(`${getAccountOrigin()}?error=spotify_auth_invalid`);
    }
    if (req.session?.userId && req.session.userId !== instance.owner_user_id) {
      return res.redirect(`${getInstanceAdminUrl(instance.slug)}?error=spotify_owner_required`);
    }
    const app = await resolveSpotifyAppCredentials(instance);
    const redirectUri = await getSpotifyAccountRedirectUri();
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
    return res.redirect(`${getInstanceAdminUrl(instance.slug)}?p=spotify&connected=1`);
  } catch (err) {
    logger.error('instance_spotify_oauth_failed', logger.errorFields(err));
    return res.redirect(`${getAccountOrigin()}?error=spotify_connection_failed`);
  }
}

module.exports = { startInstanceSpotifyAuthorize, completeInstanceSpotifyCallback };