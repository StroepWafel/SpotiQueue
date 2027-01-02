const express = require('express');
const { query, queryOne } = require('../db/pool');
const { requirePlatformSession, requireWritablePlatformSession, rejectBannedAccountWrites } = require('../middleware/auth');
const { encrypt } = require('../utils/encryption');
const { getSpotifyAccountRedirect, getPublicOrigin } = require('../utils/domains');
const { getAccountSettingsPayload, applyAccountSettingsPatch, getGoogleOAuthConfig, getGithubOAuthConfig } = require('../utils/platformSettings');
const { userHasSpotifyAppReady } = require('../utils/spotifyAppCredentials');
const { unlinkProvider } = require('../utils/userOAuthLinks');
const { checkReauth } = require('../utils/reauth');
const { startAccountLink, reauthLimiter } = require('./platform-auth');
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
  const hasCreds = await userHasSpotifyAppReady(user);
  const { redirectUri, fallbackFrom } = await getSpotifyAccountRedirect();
  res.json({
    has_client_credentials: hasCreds,
    client_id_hint: hasCreds ? `${user.spotify_client_id.slice(0, 6)}…${user.spotify_client_id.slice(-4)}` : null,
    redirectUri,
    redirectFallbackFrom: fallbackFrom
  });
}));

async function resetOwnedSpotifyConnections(userId) {
  const { resetSpotifyConnection } = require('../utils/localQueue');
  const { rows } = await query('SELECT id FROM instances WHERE owner_user_id = $1', [userId]);
  for (const row of rows) resetSpotifyConnection(row.id);
}

router.put('/spotify/credentials', routeHandler('spotify_credentials_save_failed', 'Could not save Spotify credentials', async (req, res) => {
  const clientId = readString(req.body?.clientId, 256).trim();
  const clientSecret = readString(req.body?.clientSecret, 256).trim();
  if (!clientId || !clientSecret) return res.status(400).json({ error: 'Client ID and secret required' });
  await query(
    `UPDATE users SET spotify_client_id = $1, spotify_client_secret_enc = $2, updated_at = NOW() WHERE id = $3`,
    [clientId, encrypt(clientSecret), req.session.userId]
  );
  await resetOwnedSpotifyConnections(req.session.userId);
  res.json({ success: true });
}));

router.delete('/spotify/credentials', routeHandler('spotify_credentials_clear_failed', 'Could not clear Spotify credentials', async (req, res) => {
  await query(
    `UPDATE users SET spotify_client_id = NULL, spotify_client_secret_enc = NULL, updated_at = NOW() WHERE id = $1`,
    [req.session.userId]
  );
  await resetOwnedSpotifyConnections(req.session.userId);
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
      port: process.env.PORT || '3000',
      nodeEnv: process.env.NODE_ENV || 'development',
      sessionSecretConfigured: !!process.env.SESSION_SECRET,
      encryptionKeyConfigured: !!process.env.ENCRYPTION_KEY,
      databaseConfigured: !!process.env.DATABASE_URL,
      spotifyRedirectUri: (await getSpotifyAccountRedirect()).redirectUri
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

function providerSummary(user, p) {
  return {
    linked: !!user[`${p}_id`],
    username: user[`${p}_username`] || null,
    avatar: user[`${p}_avatar`] || null,
    linked_at: user[`${p}_linked_at`] || null
  };
}

router.get('/linked-services', routeHandler('linked_services_failed', 'Could not load linked services', async (req, res) => {
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!user) return res.status(401).json({ error: 'Unauthorized', authenticated: false });
  const [google, github] = await Promise.all([getGoogleOAuthConfig(), getGithubOAuthConfig()]);
  res.json({
    has_password: !!user.password_hash,
    totp_enabled: !!user.totp_enabled_at,
    google_oauth_configured: !!(google.clientId && google.clientSecret),
    github_oauth_configured: !!(github.clientId && github.clientSecret),
    google: providerSummary(user, 'google'),
    github: providerSummary(user, 'github')
  });
}));

router.get('/github/link', requireWritablePlatformSession, routeHandler('github_link_failed', 'Could not start linking GitHub', (req, res) => (
  startAccountLink(req, res, 'github')
)));

for (const [provider, other, label, otherLabel] of [['google', 'github', 'Google', 'GitHub'], ['github', 'google', 'GitHub', 'Google']]) {
  router.delete(`/${provider}`, requireWritablePlatformSession, reauthLimiter, routeHandler(`${provider}_unlink_failed`, `Could not unlink ${label}`, async (req, res) => {
    const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    if (!user?.[`${provider}_id`]) return res.json({ success: true });
    if (!user.password_hash && !user[`${other}_id`]) {
      return res.status(400).json({ error: `Set a password or keep ${otherLabel} linked before unlinking ${label}` });
    }
    const denied = await checkReauth(user, req.body);
    if (denied) return res.status(401).json(denied);
    await unlinkProvider(user.id, provider);
    logger.info(`account_${provider}_unlinked`, { ...logger.requestFields(req), userId: user.id });
    res.json({ success: true });
  }));
}

module.exports = router;
