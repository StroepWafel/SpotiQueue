const express = require('express');
const { query, queryOne } = require('../db/pool');
const { requirePlatformSession, requireWritablePlatformSession, rejectBannedAccountWrites } = require('../middleware/auth');
const { encrypt } = require('../utils/encryption');
const { getSpotifyAccountRedirectUri } = require('../utils/domains');
const { isSpotifyByoRequired, getAccountSettingsPayload, applyAccountSettingsPatch } = require('../utils/platformSettings');
const { getUserSetting, setUserSetting } = require('../utils/config');
const logger = require('../utils/logger');

const router = express.Router();

router.get('/spotify/callback', async (req, res) => {
  const { completeInstanceSpotifyCallback } = require('../utils/spotifyOwnerOAuth');
  return completeInstanceSpotifyCallback(req, res);
});

router.use(requirePlatformSession);
router.use(rejectBannedAccountWrites);

router.get('/spotify/credentials', async (req, res) => {
  const user = await queryOne(
    'SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1',
    [req.session.userId]
  );
  const requireByo = await isSpotifyByoRequired();
  res.json({
    requireByo,
    has_client_credentials: !!(user?.spotify_client_id && user?.spotify_client_secret_enc),
    redirectUri: await getSpotifyAccountRedirectUri()
  });
});

router.put('/spotify/credentials', async (req, res) => {
  if (!(await isSpotifyByoRequired())) {
    return res.status(403).json({ error: 'Platform Spotify credentials are in use' });
  }
  const { clientId, clientSecret } = req.body || {};
  if (!clientId || !clientSecret) return res.status(400).json({ error: 'Client ID and secret required' });
  await query(
    `UPDATE users SET spotify_client_id = $1, spotify_client_secret_enc = $2, updated_at = NOW() WHERE id = $3`,
    [clientId.trim(), encrypt(clientSecret.trim()), req.session.userId]
  );
  res.json({ success: true });
});

router.delete('/spotify/credentials', async (req, res) => {
  if (!(await isSpotifyByoRequired())) {
    return res.status(403).json({ error: 'Platform Spotify credentials are in use' });
  }
  await query(
    `UPDATE users SET spotify_client_id = NULL, spotify_client_secret_enc = NULL, updated_at = NOW() WHERE id = $1`,
    [req.session.userId]
  );
  res.json({ success: true });
});

router.get('/settings/platform', async (req, res) => {
  res.json({ settings: await getAccountSettingsPayload() });
});

router.patch('/settings/platform', requireWritablePlatformSession, async (req, res) => {
  const changed = await applyAccountSettingsPatch(req.body || {});
  logger.info('account_platform_settings_updated', { userId: req.session.userId, changed });
  res.json({ success: true, changed });
});

router.get('/env', async (req, res) => {
  const keys = ['custom_env_json'];
  const out = {};
  for (const key of keys) {
    out[key] = (await getUserSetting(req.session.userId, key)) || '';
  }
  res.json(out);
});

router.put('/env', requireWritablePlatformSession, async (req, res) => {
  const body = req.body?.custom_env_json;
  if (typeof body !== 'string') return res.status(400).json({ error: 'custom_env_json string required' });
  await setUserSetting(req.session.userId, 'custom_env_json', body);
  res.json({ success: true });
});

module.exports = router;