const express = require('express');
const { query, queryOne } = require('../db/pool');
const { routeHandler } = require('../utils/routeHandler');
const { requireAdminSession } = require('../middleware/adminSession');
const { clearTokenCache, clearPlayerCaches } = require('../utils/spotify');
const { resolveSpotifyDisplayName } = require('../utils/spotifyProfile');
const { isSpotifyByoRequired } = require('../utils/platformSettings');
const { resolveSpotifyAppCredentials } = require('../utils/spotifyAppCredentials');
const { startInstanceSpotifyAuthorize, completeInstanceSpotifyCallback } = require('../utils/spotifyOwnerOAuth');
const { getSpotifyAccountRedirect } = require('../utils/domains');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

/** Legacy per-slug callback. The OAuth state still identifies the queue. */
router.get('/callback', routeHandler('spotify_callback_failed', 'Could not finish Spotify sign-in', completeInstanceSpotifyCallback));

router.use(requireAdminSession);

router.get('/authorize', routeHandler('instance_spotify_authorize_failed', 'Could not start Spotify sign-in', async (req, res) => {
  res.json(await startInstanceSpotifyAuthorize(req.instance, req, { res }));
}));

router.get('/status', routeHandler('instance_spotify_status_failed', 'Could not load Spotify status', async (req, res) => {
  const instance = req.instance;
  const profile = await resolveSpotifyDisplayName(instance);
  const requireByo = await isSpotifyByoRequired();
  const app = await resolveSpotifyAppCredentials(instance);
  const owner = await queryOne('SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1', [instance.owner_user_id]);
  const { redirectUri, fallbackFrom } = await getSpotifyAccountRedirect();
  res.json({
    connected: !!(instance.spotify_refresh_token_enc && (profile.spotify_user_id || instance.spotify_user_id)),
    spotify_user_id: profile.spotify_user_id,
    spotify_display_name: profile.spotify_display_name,
    has_client_credentials: requireByo
      ? !!(owner?.spotify_client_id && owner?.spotify_client_secret_enc)
      : !!(app.clientId && app.clientSecret),
    requireByo,
    redirectUri,
    redirectFallbackFrom: fallbackFrom
  });
}));

router.post('/disconnect', routeHandler('instance_spotify_disconnect_failed', 'Failed to disconnect Spotify account', async (req, res) => {
  await query(
    `UPDATE instances SET spotify_refresh_token_enc = NULL, spotify_user_id = NULL, spotify_display_name = NULL, updated_at = NOW()
     WHERE id = $1`,
    [req.instanceId]
  );
  clearTokenCache(req.instanceId);
  clearPlayerCaches(req.instanceId);
  logger.info('instance_spotify_disconnected', { ...logger.requestFields(req), instanceId: req.instanceId });
  res.json({ success: true });
}));

function credentialsMoved(req, res) {
  res.status(410).json({
    error: 'Spotify app credentials are managed in System settings, not per queue.',
    code: 'byok_account_scoped'
  });
}
router.put('/credentials', credentialsMoved);
router.delete('/credentials', credentialsMoved);

module.exports = router;
module.exports.credentialsMoved = credentialsMoved;
