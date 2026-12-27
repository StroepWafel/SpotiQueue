const express = require('express');
const axios = require('axios');
const { routeHandler } = require('../utils/routeHandler');
const { startInstanceSpotifyAuthorize } = require('../utils/spotifyOwnerOAuth');
const { query, queryOne } = require('../db/pool');
const { encrypt, decrypt } = require('../utils/encryption');
const { requireAdminSession, resolveAdminAuth } = require('../middleware/adminSession');
const { clearTokenCache, clearPlayerCaches } = require('../utils/spotify');
const { resolveSpotifyAppCredentials } = require('../utils/spotifyAppCredentials');
const { getPublicOrigin, getInstanceAdminUrl, toSpotifyRedirectUri, getSpotifyAccountRedirect } = require('../utils/domains');

const router = express.Router({ mergeParams: true });

function instanceSpotifyRedirectUri(slug) {
  const raw = `${getPublicOrigin()}/${slug}/api/auth/callback`;
  return toSpotifyRedirectUri(raw);
}

router.get('/authorize', requireAdminSession, routeHandler('instance_spotify_authorize_failed', 'Could not start Spotify sign-in', async (req, res) => {
  const { authUrl, redirectUri, redirectFallbackFrom } = await startInstanceSpotifyAuthorize(req.instance, req, { res });
  res.json({ authUrl, redirectUri, redirectFallbackFrom });
}));

router.get('/callback', async (req, res) => {
  const { code, error, state } = req.query;
  const slug = req.instanceSlug;
  const adminUrl = getInstanceAdminUrl(slug);

  if (error || !code || !state) {
    return res.redirect(`${adminUrl}?error=spotify_auth_failed`);
  }

  try {
    const instance = await queryOne(
      `SELECT * FROM instances WHERE id = $1 AND spotify_oauth_state = $2 AND spotify_oauth_state_at > NOW() - INTERVAL '15 minutes'`,
      [req.instanceId, state]
    );
    if (!instance) {
      return res.redirect(`${adminUrl}?error=spotify_auth_invalid`);
    }

    const app = await resolveSpotifyAppCredentials(instance);
    const redirectUri = instanceSpotifyRedirectUri(slug);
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
        spotify_oauth_state = NULL, spotify_oauth_state_at = NULL, updated_at = NOW() WHERE id = $1`,
      [instance.id, encrypt(tokenResponse.data.refresh_token), userResponse.data.id, displayName]
    );
    clearTokenCache(instance.id);

    res.redirect(`${adminUrl}?p=spotify&connected=1`);
  } catch (err) {
    console.error('Token exchange error:', err.response?.data || err.message);
    res.redirect(`${adminUrl}?error=spotify_connection_failed`);
  }
});

router.get('/status', async (req, res) => {
  try {
    const instance = req.instance;
    const refreshEnc = instance.spotify_refresh_token_enc;
    const hasRefreshToken = !!(refreshEnc && decrypt(refreshEnc));
    const app = await resolveSpotifyAppCredentials(instance);
    let redirect = {};
    if ((await resolveAdminAuth(req)).authenticated) {
      const { redirectUri, fallbackFrom } = await getSpotifyAccountRedirect();
      redirect = { redirectUri, redirectFallbackFrom: fallbackFrom };
    }
    res.json({
      ...redirect,
      connected: hasRefreshToken && !!app.clientId && !!app.clientSecret && !!instance.spotify_user_id,
      hasRefreshToken,
      hasClientId: !!app.clientId,
      hasClientSecret: !!app.clientSecret,
      userId: instance.spotify_user_id || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/disconnect', requireAdminSession, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    await query(
      `UPDATE instances SET spotify_refresh_token_enc = NULL, spotify_user_id = NULL, spotify_display_name = NULL, updated_at = NOW()
       WHERE id = $1`,
      [instanceId]
    );
    clearTokenCache(instanceId);
    clearPlayerCaches(instanceId);
    res.json({ success: true, message: 'Spotify account disconnected successfully' });
  } catch (error) {
    console.error('Disconnect error:', error);
    res.status(500).json({ error: 'Failed to disconnect Spotify account' });
  }
});

module.exports = router;