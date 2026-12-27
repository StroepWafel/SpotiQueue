const express = require('express');
const { query, queryOne, queryMany } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { requireAdminSession, resolveAdminAuth } = require('../middleware/adminSession');
const { isTotpEnabled, verifyTotp } = require('../utils/adminLogin');
const { verifyAdminPassword, upgradePasswordToHashIfNeeded } = require('../utils/adminPassword');
const { EDITABLE_ENV, EDITABLE_KEYS, listEditableEnvForAdmin, setEnvVar, removeEnvVar } = require('../utils/envFile');
const { buildInstanceQueueUrl, getInstanceAdminUrl } = require('../utils/domains');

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

router.post('/login', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { password, totp } = req.body || {};
    if (!(await verifyAdminPassword(instanceId, password))) {
      return res.status(401).json({ error: 'Invalid password' });
    }
    if (await isTotpEnabled(instanceId)) {
      if (!(await verifyTotp(instanceId, totp))) {
        return res.status(401).json({ error: 'Invalid or missing TOTP code', totpRequired: true });
      }
    }
    await upgradePasswordToHashIfNeeded(instanceId, password);
    req.session.regenerate((regErr) => {
      if (regErr) {
        console.error('Session regenerate error:', regErr);
        return res.status(500).json({ error: 'Session failed' });
      }
      req.session.adminAuthenticated = true;
      req.session.adminInstanceId = instanceId;
      req.session.save((saveErr) => {
        if (saveErr) {
          console.error('Session save error:', saveErr);
          return res.status(500).json({ error: 'Session failed' });
        }
        res.json({ success: true, authenticated: true });
      });
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('Session destroy error:', err);
      return res.status(500).json({ error: 'Logout failed' });
    }
    res.json({ success: true });
  });
});

router.get('/session', async (req, res) => {
  try {
    const auth = await resolveAdminAuth(req);
    res.json({
      authenticated: auth.authenticated,
      authMethod: auth.authMethod,
      totpRequired: auth.authenticated && auth.authMethod === 'password' ? await isTotpEnabled(req.instanceId) : false
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.use(requireAdminSession);

const songListsAdmin = require('./song-lists').adminRouter;
const adminLiveQueue = require('./admin-live-queue');
const guestAllowlistRouter = require('./guest-allowlist');

router.use('/song-lists', songListsAdmin);
router.use('/', adminLiveQueue);
router.use('/guest-allowlist', guestAllowlistRouter);

router.get('/env', (req, res) => {
  try {
    res.json({ vars: listEditableEnvForAdmin() });
  } catch (error) {
    console.error('Error reading env vars:', error);
    res.status(500).json({ error: 'Failed to read environment variables' });
  }
});

router.put('/env', (req, res) => {
  try {
    const updates = req.body?.updates;
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      return res.status(400).json({ error: 'updates object required' });
    }

    const metaByKey = Object.fromEntries(EDITABLE_ENV.map((m) => [m.key, m]));
    const applied = [];
    const skipped = [];
    let needsRestart = false;

    for (const [key, value] of Object.entries(updates)) {
      const meta = metaByKey[key];
      if (!meta || !EDITABLE_KEYS.has(key)) {
        skipped.push({ key, reason: 'not editable' });
        continue;
      }
      if (value === null) {
        removeEnvVar(key);
        applied.push(key);
        if (meta.needsRestart) needsRestart = true;
        continue;
      }
      if (value === undefined) continue;
      const str = String(value);
      if (meta.secret && str.trim() === '') {
        skipped.push({ key, reason: 'unchanged' });
        continue;
      }
      setEnvVar(key, str);
      applied.push(key);
      if (meta.needsRestart) needsRestart = true;
    }

    if (applied.includes('SPOTIFY_CLIENT_ID') || applied.includes('SPOTIFY_CLIENT_SECRET') || applied.includes('SPOTIFY_REFRESH_TOKEN')) {
      try {
        const spotifyUtils = require('../utils/spotify');
        if (spotifyUtils.clearTokenCache) spotifyUtils.clearTokenCache(req.instanceId);
      } catch {
        /* ignore */
      }
    }

    res.json({ success: true, applied, skipped, needsRestart, vars: listEditableEnvForAdmin() });
  } catch (error) {
    console.error('Error updating env vars:', error);
    res.status(500).json({ error: error.message || 'Failed to update environment variables' });
  }
});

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

    let sql = 'SELECT * FROM fingerprints WHERE instance_id = $1';
    const params = [instanceId];
    if (status) {
      sql += ' AND status = $2';
      params.push(status);
    }
    sql += ` ORDER BY ${sortColumn} DESC NULLS LAST LIMIT 100`;

    const devices = await queryMany(sql, params);
    const now = Math.floor(Date.now() / 1000);

    const devicesWithStatus = devices.map((device) => {
      const isCoolingDown = device.cooldown_expires && device.cooldown_expires > now;
      const cooldownRemaining = isCoolingDown ? device.cooldown_expires - now : 0;
      return {
        ...device,
        is_cooling_down: isCoolingDown,
        cooldown_remaining: cooldownRemaining,
        display_id: device.id.substring(0, 8) + '...'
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

    const device = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, id]
    );
    if (!device) return res.status(404).json({ error: 'Device not found' });

    const attempts = await queryMany(
      `SELECT * FROM queue_attempts WHERE instance_id = $1 AND fingerprint_id = $2 ORDER BY timestamp DESC LIMIT $3`,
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
    await query('DELETE FROM pending_queues WHERE instance_id = $1', [instanceId]);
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