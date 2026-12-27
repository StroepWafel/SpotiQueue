const express = require('express');
const { query, queryOne, queryMany } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { requireAdminSession, resolveAdminAuth } = require('../middleware/adminSession');
const { clearSessionCookie } = require('../utils/sessionCookies');
const { routeHandler } = require('../utils/routeHandler');
const { buildInstanceQueueUrl, getInstanceAdminUrl, getPublicOrigin, getSpotifyAccountRedirectUri } = require('../utils/domains');
const { getResolvedPlatformSetting, applyAccountSettingsPatch } = require('../utils/platformSettings');
const { resolveSpotifyAppCredentials } = require('../utils/spotifyAppCredentials');
const { isGithubOAuthConfigured, isGoogleOAuthConfigured } = require('../utils/guest-auth');
const { isSmtpConfigured } = require('../utils/email');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

async function getCooldownFingerprintIds(instanceId, fingerprint) {
  if (fingerprint.github_id) {
    const rows = await queryMany(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND github_id = $2',
      [instanceId, fingerprint.github_id]
    );
    return rows.map((r) => r.id);
  }
  if (fingerprint.google_id) {
    const rows = await queryMany(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND google_id = $2',
      [instanceId, fingerprint.google_id]
    );
    return rows.map((r) => r.id);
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
  res.json({ authenticated: auth.authenticated, authMethod: auth.authMethod, signedIn: auth.signedIn });
}));

router.use(requireAdminSession);

const songListsAdmin = require('./song-lists').adminRouter;
const adminLiveQueue = require('./admin-live-queue');
const guestAllowlistRouter = require('./guest-allowlist');

router.use('/song-lists', songListsAdmin);
router.use('/', adminLiveQueue);
router.use('/guest-allowlist', guestAllowlistRouter);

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

router.get('/devices', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { status, sort = 'last_queue_attempt' } = req.query;
    const SORT_COLUMNS = new Set([
      'last_queue_attempt',
      'first_seen',
      'cooldown_expires',
      'created_at',
      'username',
      'status'
    ]);
    const sortColumn = SORT_COLUMNS.has(sort) ? sort : 'last_queue_attempt';

    let sql = 'SELECT id, username, status, first_seen, last_queue_attempt, cooldown_expires FROM fingerprints WHERE instance_id = $1';
    const params = [instanceId];
    if (status) {
      sql += ' AND status = $2';
      params.push(status);
    }
    sql += ` ORDER BY ${sortColumn} DESC NULLS LAST LIMIT 100`;

    const devices = await queryMany(sql, params);
    const now = Math.floor(Date.now() / 1000);

    const devicesWithStatus = devices.map((device) => {
      const isCoolingDown = !!(device.cooldown_expires && device.cooldown_expires > now);
      return {
        id: device.id,
        display_id: device.id.substring(0, 8) + '...',
        username: device.username,
        status: device.status,
        first_seen: device.first_seen,
        last_queue_attempt: device.last_queue_attempt,
        is_cooling_down: isCoolingDown,
        cooldown_remaining: isCoolingDown ? device.cooldown_expires - now : 0
      };
    });

    if (sortColumn === 'last_queue_attempt') {
      devicesWithStatus.sort((a, b) => {
        if (a.username && !b.username) return -1;
        if (!a.username && b.username) return 1;
        return (b.last_queue_attempt || 0) - (a.last_queue_attempt || 0);
      });
    }

    res.json({ devices: devicesWithStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/devices/:id', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { id } = req.params;
    const { limit = '100' } = req.query;
    const limitNum = parseInt(limit, 10);

    const row = await queryOne(
      'SELECT id, username, status, first_seen FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, id]
    );
    if (!row) return res.status(404).json({ error: 'Device not found' });
    const device = { id: row.id, username: row.username, status: row.status, first_seen: row.first_seen };

    const attempts = await queryMany(
      `SELECT id, timestamp, track_name, artist_name, status, error_message FROM queue_attempts WHERE instance_id = $1 AND fingerprint_id = $2 ORDER BY timestamp DESC LIMIT $3`,
      [instanceId, id, limitNum]
    );
    const totalRow = await queryOne(
      'SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND fingerprint_id = $2',
      [instanceId, id]
    );

    res.json({ device, attempts, total_attempts: totalRow?.count ?? 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/:id/reset-cooldown', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { id } = req.params;

    const device = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, id]
    );
    if (!device) return res.status(404).json({ error: 'Device not found' });

    const now = Math.floor(Date.now() / 1000);
    const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
    const cooldownWindowStart = now - cooldownDuration;
    const cooldownIds = await getCooldownFingerprintIds(instanceId, device);

    await query(`UPDATE fingerprints SET cooldown_expires = NULL WHERE instance_id = $1 AND id = ANY($2::text[])`, [
      instanceId,
      cooldownIds
    ]);
    await query(
      `UPDATE queue_attempts SET timestamp = $3
       WHERE instance_id = $1 AND fingerprint_id = ANY($2::text[]) AND status = 'success' AND timestamp > $4`,
      [instanceId, cooldownIds, cooldownWindowStart - 1, cooldownWindowStart]
    );

    res.json({ success: true, message: 'Cooldown reset' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/:id/block', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { id } = req.params;
    const device = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, id]
    );
    if (!device) return res.status(404).json({ error: 'Device not found' });
    await query('UPDATE fingerprints SET status = $3 WHERE instance_id = $1 AND id = $2', [instanceId, id, 'blocked']);
    res.json({ success: true, message: 'Device blocked' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/:id/unblock', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { id } = req.params;
    const device = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, id]
    );
    if (!device) return res.status(404).json({ error: 'Device not found' });
    await query('UPDATE fingerprints SET status = $3 WHERE instance_id = $1 AND id = $2', [instanceId, id, 'active']);
    res.json({ success: true, message: 'Device unblocked' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/reset-all-cooldowns', async (req, res) => {
  try {
    await query('UPDATE fingerprints SET cooldown_expires = NULL WHERE instance_id = $1', [req.instanceId]);
    res.json({ success: true, message: 'All cooldowns reset' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/banned-tracks', async (req, res) => {
  try {
    const tracks = await queryMany(
      'SELECT * FROM banned_tracks WHERE instance_id = $1 ORDER BY created_at DESC',
      [req.instanceId]
    );
    res.json({ tracks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/banned-tracks', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { track_id, artist_id, reason } = req.body;
    if (!track_id) return res.status(400).json({ error: 'Track ID required' });

    await query(
      `INSERT INTO banned_tracks (instance_id, track_id, artist_id, reason) VALUES ($1, $2, $3, $4)`,
      [instanceId, track_id, artist_id || null, reason || null]
    );
    res.json({ success: true, message: 'Track banned' });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ error: 'Track already banned' });
    }
    res.status(500).json({ error: error.message });
  }
});

router.delete('/banned-tracks/:trackId', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { trackId } = req.params;
    const result = await query('DELETE FROM banned_tracks WHERE instance_id = $1 AND track_id = $2', [
      instanceId,
      trackId
    ]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Banned track not found' });
    }
    res.json({ success: true, message: 'Track unbanned' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/client-url', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const slug = req.instanceSlug;
    const url =
      (await getConfig(instanceId, 'queue_url')) || buildInstanceQueueUrl(slug) || getInstanceAdminUrl(slug);
    res.json({ url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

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

router.post('/reset-all-data', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    await query('DELETE FROM queue_attempts WHERE instance_id = $1', [instanceId]);
    await query('DELETE FROM votes WHERE instance_id = $1', [instanceId]);
    await query('DELETE FROM queue_items WHERE instance_id = $1', [instanceId]);
    await query('DELETE FROM queue_depth_samples WHERE instance_id = $1', [instanceId]);
    await query('DELETE FROM prequeue WHERE instance_id = $1', [instanceId]);
    await query('DELETE FROM fingerprints WHERE instance_id = $1', [instanceId]);
    await query('DELETE FROM banned_tracks WHERE instance_id = $1', [instanceId]);
    res.json({
      success: true,
      message: 'All data has been reset. Devices, stats, and banned tracks have been cleared.'
    });
  } catch (error) {
    console.error('Error resetting data:', error);
    res.status(500).json({ error: `Failed to reset data: ${error.message}` });
  }
});

module.exports = router;