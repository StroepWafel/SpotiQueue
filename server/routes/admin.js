const express = require('express');
const { query, queryOne, queryMany } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { requireAdminSession, resolveAdminAuth } = require('../middleware/adminSession');
const { clearSessionCookie } = require('../utils/sessionCookies');
const { routeHandler, readString } = require('../utils/routeHandler');
const { buildInstanceQueueUrl, getPublicOrigin, getSpotifyAccountRedirectUri } = require('../utils/domains');
const { getResolvedPlatformSetting, applyAccountSettingsPatch } = require('../utils/platformSettings');
const { resolveSpotifyAppCredentials } = require('../utils/spotifyAppCredentials');
const { isGithubOAuthConfigured, isGoogleOAuthConfigured } = require('../utils/guest-auth');
const { isSmtpConfigured } = require('../utils/email');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

/** Shorten opaque fingerprint ids for list UI (full id still returned as `id`). */
function formatDeviceDisplayId(id) {
  const raw = String(id || '');
  if (raw.length <= 16) return raw;
  return `${raw.slice(0, 16)}…`;
}

async function getCooldownFingerprintIds(instanceId, fingerprint) {
  for (const column of ['github_id', 'google_id', 'discord_id']) {
    if (fingerprint[column]) {
      const rows = await queryMany(
        `SELECT id FROM fingerprints WHERE instance_id = $1 AND ${column} = $2`,
        [instanceId, fingerprint[column]]
      );
      return rows.map((r) => r.id);
    }
  }
  return [fingerprint.id];
}

router.post('/logout', routeHandler('admin_logout_failed', 'Logout failed', async (req, res) => {
  if (req.session) {
    await new Promise((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));
  }
  clearSessionCookie(res);
  res.json({ success: true });
}));

router.get('/session', routeHandler('admin_session_failed', 'Could not load your session', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const auth = await resolveAdminAuth(req);
  const payload = { authenticated: auth.authenticated, authMethod: auth.authMethod, signedIn: auth.signedIn };
  if (auth.authenticated && req.instance) {
    payload.instance = {
      slug: req.instance.slug,
      displayName: (req.instance.display_name || '').trim() || req.instance.slug,
      spotifyConnected: !!(req.instance.spotify_refresh_token_enc && req.instance.spotify_user_id)
    };
  }
  res.json(payload);
}));

router.use(requireAdminSession);

const songListsAdmin = require('./songListsAdmin');
const adminLiveQueue = require('./admin-live-queue');
const guestAllowlistRouter = require('./guest-allowlist');

router.use('/songs', songListsAdmin);
router.use('/', adminLiveQueue);
router.use(guestAllowlistRouter);

const HOST_SETTING_KEYS = ['log_level', 'session_remember_days', 'spotify_account_redirect_uri'];

async function hostSettingsPayload(instance) {
  const settings = {};
  for (const key of HOST_SETTING_KEYS) settings[key] = (await getResolvedPlatformSetting(key)) || '';
  const [spotify, google, github, smtp, spotifyRedirectUri] = await Promise.all([
    resolveSpotifyAppCredentials(instance),
    isGoogleOAuthConfigured(),
    isGithubOAuthConfigured(),
    isSmtpConfigured(),
    getSpotifyAccountRedirectUri()
  ]);
  return {
    settings,
    spotifyRedirectUri,
    integrations: { spotify: !!(spotify.clientId && spotify.clientSecret), google, github, smtp },
    runtime: {
      publicOrigin: getPublicOrigin(),
      port: process.env.PORT || '5000',
      nodeEnv: process.env.NODE_ENV || 'development',
      databaseConfigured: !!process.env.DATABASE_URL,
      sessionSecretConfigured: !!process.env.SESSION_SECRET,
      encryptionKeyConfigured: !!process.env.ENCRYPTION_KEY
    }
  };
}

router.get('/host', routeHandler('admin_host_load_failed', 'Could not load host settings', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await hostSettingsPayload(req.instance));
}));

router.put('/host', routeHandler('admin_host_save_failed', 'Could not save host settings', async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Settings object required' });
  }
  const unknown = Object.keys(body).filter((key) => !HOST_SETTING_KEYS.includes(key));
  if (unknown.length) return res.status(400).json({ error: `Unknown host setting: ${unknown[0]}` });
  for (const key of ['log_level', 'session_remember_days']) {
    if (body[key] !== undefined && String(body[key] ?? '').trim() === '') {
      return res.status(400).json({ error: 'Enter a value for this setting', field: key });
    }
  }
  try {
    const changed = await applyAccountSettingsPatch(body);
    logger.info('admin_host_settings_updated', { userId: req.session.userId, changed });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, field: err.field });
    throw err;
  }
  res.json({ success: true, ...(await hostSettingsPayload(req.instance)) });
}));

router.get('/devices', routeHandler('instance_devices_failed', 'Could not complete the device request', async (req, res) => {
  const instanceId = req.instanceId;
  const { status, sort = 'last_queue_attempt', order = 'desc' } = req.query;
  const SORT_COLUMNS = new Set([
    'id',
    'last_queue_attempt',
    'first_seen',
    'cooldown_expires',
    'created_at',
    'username',
    'status'
  ]);
  const sortColumn = SORT_COLUMNS.has(sort) ? sort : 'last_queue_attempt';
  const sortDir = order === 'asc' ? 'ASC' : 'DESC';
  const nullsPlacement = sortDir === 'ASC' ? 'NULLS FIRST' : 'NULLS LAST';

  let sql = 'SELECT * FROM fingerprints WHERE instance_id = $1';
  const params = [instanceId];
  if (typeof status === 'string' && status) {
    sql += ' AND status = $2';
    params.push(status);
  }
  sql += ` ORDER BY ${sortColumn} ${sortDir} ${nullsPlacement} LIMIT 100`;

  const result = await query(sql, params);
  const now = Math.floor(Date.now() / 1000);

  const devices = result.rows.map((device) => {
    const isCoolingDown = device.cooldown_expires && device.cooldown_expires > now;
    return {
      ...device,
      is_cooling_down: isCoolingDown,
      cooldown_remaining: isCoolingDown ? device.cooldown_expires - now : 0,
      display_id: formatDeviceDisplayId(device.id)
    };
  });

  res.json({ devices });
}));

router.get('/devices/:id', routeHandler('instance_devices_failed', 'Could not complete the device request', async (req, res) => {
  const instanceId = req.instanceId;
  const { id } = req.params;
  const limitNum = Math.min(200, Math.max(1, parseInt(req.query.limit || '100', 10) || 100));

  const device = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, id]
  );
  if (!device) return res.status(404).json({ error: 'Device not found' });

  const attempts = await query(
    `SELECT * FROM queue_attempts WHERE instance_id = $1 AND fingerprint_id = $2
     ORDER BY timestamp DESC LIMIT $3`,
    [instanceId, id, limitNum]
  );
  const total = await queryOne(
    'SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND fingerprint_id = $2',
    [instanceId, id]
  );

  res.json({ device, attempts: attempts.rows, total_attempts: total?.count ?? 0 });
}));

router.post('/devices/:id/reset-cooldown', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const device = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, req.params.id]
    );
    if (!device) return res.status(404).json({ error: 'Device not found' });

    const now = Math.floor(Date.now() / 1000);
    const cooldownDuration = parseInt(await getConfig(instanceId, 'cooldown_duration') || '300', 10);
    const cooldownWindowStart = now - cooldownDuration;
    const cooldownIds = await getCooldownFingerprintIds(instanceId, device);
    const fingerprintPlaceholders = cooldownIds.map((_, i) => `$${i + 2}`).join(',');
    const attemptPlaceholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
    const tsParam = cooldownIds.length + 3;

    await query(
      `UPDATE fingerprints SET cooldown_expires = NULL WHERE instance_id = $1 AND id IN (${fingerprintPlaceholders})`,
      [instanceId, ...cooldownIds]
    );
    await query(
      `UPDATE queue_attempts SET timestamp = $2
       WHERE instance_id = $1 AND fingerprint_id IN (${attemptPlaceholders}) AND status = 'success' AND timestamp > $${tsParam}`,
      [instanceId, cooldownWindowStart - 1, ...cooldownIds, cooldownWindowStart]
    );

    logger.info('instance_device_cooldown_reset', { ...logger.requestFields(req), deviceId: req.params.id });
    res.json({ success: true, message: 'Cooldown reset' });
  } catch (error) {
    logger.error('instance_device_cooldown_reset_error', {
      ...logger.requestFields(req),
      deviceId: req.params.id,
      ...logger.errorFields(error)
    });
    res.status(500).json({ error: 'Failed to reset cooldown.' });
  }
});

router.post('/devices/:id/block', routeHandler('instance_devices_failed', 'Could not complete the device request', async (req, res) => {
  const result = await query(
    `UPDATE fingerprints SET status = 'blocked' WHERE instance_id = $1 AND id = $2 RETURNING id`,
    [req.instanceId, req.params.id]
  );
  if (result.rowCount === 0) return res.status(404).json({ error: 'Device not found' });
  logger.info('instance_device_blocked', { ...logger.requestFields(req), deviceId: req.params.id });
  res.json({ success: true, message: 'Device blocked' });
}));

router.post('/devices/:id/unblock', routeHandler('instance_devices_failed', 'Could not complete the device request', async (req, res) => {
  const result = await query(
    `UPDATE fingerprints SET status = 'active' WHERE instance_id = $1 AND id = $2 RETURNING id`,
    [req.instanceId, req.params.id]
  );
  if (result.rowCount === 0) return res.status(404).json({ error: 'Device not found' });
  logger.info('instance_device_unblocked', { ...logger.requestFields(req), deviceId: req.params.id });
  res.json({ success: true, message: 'Device unblocked' });
}));

router.post('/devices/reset-all-cooldowns', routeHandler('instance_devices_failed', 'Could not complete the device request', async (req, res) => {
  await query(
    'UPDATE fingerprints SET cooldown_expires = NULL WHERE instance_id = $1',
    [req.instanceId]
  );
  logger.info('instance_all_cooldowns_reset', { ...logger.requestFields(req) });
  res.json({ success: true, message: 'All cooldowns reset' });
}));

router.get('/pending-counts', routeHandler('admin_pending_counts_error', 'Failed to load pending counts.', async (req, res) => {
  const { countPending } = require('../utils/guestWhitelistRequests');
  const [songRow, prequeueRow, whitelistPending] = await Promise.all([
    queryOne(`SELECT COUNT(*)::int AS c FROM guest_song_requests WHERE instance_id = $1 AND status = 'pending'`, [req.instanceId]),
    queryOne(`SELECT COUNT(*)::int AS c FROM prequeue WHERE instance_id = $1 AND status = 'pending'`, [req.instanceId]),
    countPending(req.instanceId)
  ]);
  res.json({
    guest_song_requests: songRow?.c || 0,
    prequeue: prequeueRow?.c || 0,
    guest_whitelist_requests: whitelistPending || 0
  });
}));

router.get('/banned-tracks', routeHandler('instance_banned_tracks_failed', 'Failed to load banned tracks', async (req, res) => {
  const tracks = await queryMany('SELECT * FROM banned_tracks WHERE instance_id = $1 ORDER BY created_at DESC', [req.instanceId]);
  res.json({ tracks });
}));

router.post('/banned-tracks', routeHandler('instance_track_ban_failed', 'Failed to ban track', async (req, res) => {
  const trackId = readString(req.body?.track_id, 128).trim();
  if (!trackId) return res.status(400).json({ error: 'Track ID required' });
  const result = await query(
    `INSERT INTO banned_tracks (instance_id, track_id, artist_id, reason, source)
     SELECT $1, $2, $3, $4, 'manual'
     WHERE NOT EXISTS (
       SELECT 1 FROM banned_tracks
       WHERE instance_id = $1 AND track_id = $2 AND source = 'manual'
     )`,
    [req.instanceId, trackId, readString(req.body?.artist_id, 128) || null, readString(req.body?.reason, 500) || null]
  );
  if (result.rowCount === 0) return res.status(400).json({ error: 'Track already banned' });
  logger.info('instance_track_banned', { ...logger.requestFields(req), trackId });
  res.json({ success: true, message: 'Track banned' });
}));

router.delete('/banned-tracks/:trackId', routeHandler('instance_track_unban_failed', 'Failed to unban track', async (req, res) => {
  const result = await query('DELETE FROM banned_tracks WHERE instance_id = $1 AND track_id = $2', [req.instanceId, req.params.trackId]);
  if (result.rowCount === 0) return res.status(404).json({ error: 'Banned track not found' });
  logger.info('instance_track_unbanned', { ...logger.requestFields(req), trackId: req.params.trackId });
  res.json({ success: true, message: 'Track unbanned' });
}));

router.get('/client-url', routeHandler('instance_client_url_failed', 'Failed to load queue URL', async (req, res) => {
  const url = (await getConfig(req.instanceId, 'queue_url')) || buildInstanceQueueUrl(req.instanceSlug);
  res.json({ url });
}));

router.get('/stats', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const now = Math.floor(Date.now() / 1000);

    const totalDevices = await queryOne(
      'SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1',
      [instanceId]
    );
    const activeDevices = await queryOne(
      `SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1 AND status = 'active'`,
      [instanceId]
    );
    const blockedDevices = await queryOne(
      `SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1 AND status = 'blocked'`,
      [instanceId]
    );
    const coolingDown = await queryOne(
      'SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1 AND cooldown_expires > $2',
      [instanceId, now]
    );
    const totalAttempts = await queryOne(
      'SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1',
      [instanceId]
    );
    const successfulAttempts = await queryOne(
      `SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND status = 'success'`,
      [instanceId]
    );

    res.json({
      devices: {
        total: totalDevices?.count ?? 0,
        active: activeDevices?.count ?? 0,
        blocked: blockedDevices?.count ?? 0,
        cooling_down: coolingDown?.count ?? 0
      },
      queue_attempts: {
        total: totalAttempts?.count ?? 0,
        successful: successfulAttempts?.count ?? 0
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function confirmsSlug(req) {
  return readString(req.body?.confirmSlug, 128).toLowerCase().trim() === req.instance.slug;
}

router.post('/reset-settings', routeHandler('instance_settings_reset_failed', 'Failed to reset settings', async (req, res) => {
  if (!confirmsSlug(req)) return res.status(400).json({ error: 'Type the queue slug to confirm.' });
  const { resetInstanceConfigToDefaults } = require('../db');
  await resetInstanceConfigToDefaults(req.instanceId);
  logger.warn('instance_settings_reset', { ...logger.requestFields(req), instanceId: req.instanceId });
  res.json({ success: true, message: 'Settings restored to defaults.' });
}));

router.post('/reset-all-data', routeHandler('instance_data_reset_failed', 'Failed to clear guest data', async (req, res) => {
  if (!confirmsSlug(req)) return res.status(400).json({ error: 'Type the queue slug to confirm.' });
  const instanceId = req.instanceId;
  for (const table of ['queue_attempts', 'votes', 'queue_items', 'queue_depth_samples', 'prequeue', 'guest_sessions', 'fingerprints', 'banned_tracks']) {
    await query(`DELETE FROM ${table} WHERE instance_id = $1`, [instanceId]);
  }
  logger.warn('instance_data_reset', { ...logger.requestFields(req), instanceId });
  res.json({ success: true, message: 'Guest data has been cleared.' });
}));

module.exports = router;