const express = require('express');
const { query, queryOne } = require('../db/pool');
const { requirePlatformSession, requireWritablePlatformSession, rejectBannedAccountWrites } = require('../middleware/auth');
const { encrypt } = require('../utils/encryption');
const { getSpotifyAccountRedirect, getPublicOrigin } = require('../utils/domains');
const { isSpotifyByoRequired, getAccountSettingsPayload, applyAccountSettingsPatch } = require('../utils/platformSettings');
const { getUserSetting, setUserSetting } = require('../utils/config');
const { getOAuthRedirectUri } = require('../utils/oauthState');
const { routeHandler, readString } = require('../utils/routeHandler');
const logger = require('../utils/logger');

const router = express.Router();

router.get('/spotify/callback', routeHandler('spotify_callback_failed', 'Could not finish Spotify sign-in', async (req, res) => {
  const { completeInstanceSpotifyCallback } = require('../utils/spotifyOwnerOAuth');
  return completeInstanceSpotifyCallback(req, res);
}));

router.use(requirePlatformSession);
router.use(rejectBannedAccountWrites);

router.get('/spotify/credentials', routeHandler('spotify_credentials_load_failed', 'Could not load Spotify credentials', async (req, res) => {
  const user = await queryOne(
    'SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1',
    [req.session.userId]
  );
  const requireByo = await isSpotifyByoRequired();
  const hasCreds = !!(user?.spotify_client_id && user?.spotify_client_secret_enc);
  const { redirectUri, fallbackFrom } = await getSpotifyAccountRedirect();
  res.json({
    requireByo,
    has_client_credentials: hasCreds,
    client_id_hint: hasCreds ? `${user.spotify_client_id.slice(0, 6)}…${user.spotify_client_id.slice(-4)}` : null,
    redirectUri,
    redirectFallbackFrom: fallbackFrom
  });
}));

router.put('/spotify/credentials', routeHandler('spotify_credentials_save_failed', 'Could not save Spotify credentials', async (req, res) => {
  if (!(await isSpotifyByoRequired())) {
    return res.status(403).json({ error: 'Platform Spotify credentials are in use' });
  }
  const clientId = readString(req.body?.clientId, 256).trim();
  const clientSecret = readString(req.body?.clientSecret, 256).trim();
  if (!clientId || !clientSecret) return res.status(400).json({ error: 'Client ID and secret required' });
  await query(
    `UPDATE users SET spotify_client_id = $1, spotify_client_secret_enc = $2, updated_at = NOW() WHERE id = $3`,
    [clientId, encrypt(clientSecret), req.session.userId]
  );
  res.json({ success: true });
}));

router.delete('/spotify/credentials', routeHandler('spotify_credentials_clear_failed', 'Could not clear Spotify credentials', async (req, res) => {
  if (!(await isSpotifyByoRequired())) {
    return res.status(403).json({ error: 'Platform Spotify credentials are in use' });
  }
  await query(
    `UPDATE users SET spotify_client_id = NULL, spotify_client_secret_enc = NULL, updated_at = NOW() WHERE id = $1`,
    [req.session.userId]
  );
  res.json({ success: true });
}));

router.get('/settings/platform', routeHandler('platform_settings_load_failed', 'Could not load settings', async (req, res) => {
  res.json({
    settings: await getAccountSettingsPayload(),
    runtime: {
      publicOrigin: getPublicOrigin(),
      oauthRedirectUris: {
        google: await getOAuthRedirectUri('google'),
        github: await getOAuthRedirectUri('github'),
        discord: await getOAuthRedirectUri('discord')
      },
      port: process.env.PORT || '5000',
      nodeEnv: process.env.NODE_ENV || 'development',
      sessionSecretConfigured: !!process.env.SESSION_SECRET,
      encryptionKeyConfigured: !!process.env.ENCRYPTION_KEY
    }
  });
}));

router.patch('/settings/platform', requireWritablePlatformSession, routeHandler('platform_settings_save_failed', 'Could not save settings', async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Settings object required' });
  }
  try {
    const changed = await applyAccountSettingsPatch(body);
    logger.info('account_platform_settings_updated', { userId: req.session.userId, changed });
    res.json({ success: true, changed });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, field: err.field });
    throw err;
  }
}));

router.get('/env', routeHandler('account_env_load_failed', 'Could not load environment settings', async (req, res) => {
  res.json({ custom_env_json: (await getUserSetting(req.session.userId, 'custom_env_json')) || '' });
}));

router.put('/env', requireWritablePlatformSession, routeHandler('account_env_save_failed', 'Could not save environment settings', async (req, res) => {
  const body = req.body?.custom_env_json;
  if (typeof body !== 'string' || body.length > 20000) return res.status(400).json({ error: 'custom_env_json string required' });
  try {
    const parsed = JSON.parse(body || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
  } catch {
    return res.status(400).json({ error: 'custom_env_json must be a JSON object' });
  }
  await setUserSetting(req.session.userId, 'custom_env_json', body);
  res.json({ success: true });
}));

module.exports = router;
