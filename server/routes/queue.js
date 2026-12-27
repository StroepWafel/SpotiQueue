const express = require('express');
const { spotifyPollLimiter, spotifySearchLimiter, spotifyMutateLimiter, guestVoteLimiter, guestVotesPollLimiter } = require('../middleware/platformSpotifyRateLimit');
const crypto = require('crypto');
const { query, queryOne, queryMany } = require('../db/pool');
const { resolveGuestFingerprint } = require('../utils/guestFingerprint');
const { getConfig } = require('../utils/config');
const { searchTracks, getTrack, parseSpotifyUrl, addToQueue, getQueue, getSpotifySetupState } = require('../utils/spotify');
const { spotifyStateFromError, spotifyMessage, unavailableQueue } = require('../utils/spotifyAvailability');
const { getGuestAuthRequirements, sendAuthRequiredResponse } = require('../utils/guest-auth');
const { assertGuestAllowlist } = require('../utils/guestWhitelist');
const { isTrackAllowedBySongLists, filterSearchTrackIds } = require('../utils/songLists');

const router = express.Router({ mergeParams: true });

async function loadInstance(instanceId) {
  return queryOne('SELECT * FROM instances WHERE id = $1', [instanceId]);
}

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

async function isGracePeriodEnabled(instanceId) {
  if ((await getConfig(instanceId, 'queue_grace_period_enabled')) === 'false') return false;
  const seconds = parseInt((await getConfig(instanceId, 'queue_grace_period_seconds')) || '5', 10);
  return seconds > 0;
}

async function getGracePeriodSeconds(instanceId) {
  return Math.max(0, parseInt((await getConfig(instanceId, 'queue_grace_period_seconds')) || '5', 10));
}

const STALE_LOCK_SECONDS = 120;
const confirmingPendingIds = new Set();

async function clearStalePendingLocks(now) {
  await query('DELETE FROM pending_queue_locks WHERE locked_at < to_timestamp($1)', [now - STALE_LOCK_SECONDS]);
}

async function tryAcquirePendingLock(pendingId, now) {
  await clearStalePendingLocks(now);
  try {
    await query('INSERT INTO pending_queue_locks (pending_id, locked_at) VALUES ($1, to_timestamp($2))', [
      pendingId,
      now
    ]);
    return true;
  } catch (error) {
    if (error.code === '23505') return false;
    throw error;
  }
}

async function releasePendingLock(pendingId) {
  await query('DELETE FROM pending_queue_locks WHERE pending_id = $1', [pendingId]);
}

function pendingTrackPayload(pending) {
  return {
    id: pending.track_id,
    name: pending.track_name,
    artists: pending.artist_name,
    album_art: pending.album_art,
    uri: pending.track_uri
  };
}

async function applyCooldownAfterSuccess(instanceId, fingerprintId, fingerprint, now) {
  const cooldownEnabled = (await getConfig(instanceId, 'fingerprinting_enabled')) === 'true';
  const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);
  if (!cooldownEnabled || cooldownIds.length === 0) return;

  const songsBeforeCooldown = parseInt((await getConfig(instanceId, 'songs_before_cooldown')) || '1', 10);
  const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
  const cooldownWindowStart = now - cooldownDuration;

  const recentQueues = await queryOne(
    `SELECT COUNT(*)::int AS count FROM queue_attempts
     WHERE instance_id = $1 AND fingerprint_id = ANY($2::text[]) AND status = 'success' AND timestamp > $3`,
    [instanceId, cooldownIds, cooldownWindowStart]
  );
  const recentQueueCount = recentQueues ? recentQueues.count : 0;

  if (recentQueueCount >= songsBeforeCooldown) {
    const cooldownExpires = now + cooldownDuration;
    await query(
      `UPDATE fingerprints SET cooldown_expires = $3 WHERE instance_id = $1 AND id = ANY($2::text[])`,
      [instanceId, cooldownIds, cooldownExpires]
    );
  }
}

async function confirmPendingQueue(pendingId, instanceId) {
  let pending = await queryOne(
    'SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2',
    [instanceId, pendingId]
  );
  if (!pending) {
    return { ok: false, status: 404, error: 'Pending queue not found.' };
  }
  if (pending.status === 'confirmed') {
    return {
      ok: true,
      alreadyConfirmed: true,
      message: `Queued: ${pending.track_name} - ${pending.artist_name}`,
      track: pendingTrackPayload(pending)
    };
  }
  if (pending.status === 'cancelled') {
    return { ok: false, status: 410, error: 'This queue request was cancelled.' };
  }
  if (pending.status !== 'pending') {
    return { ok: false, status: 409, error: 'This queue request is no longer pending.' };
  }

  let now = Math.floor(Date.now() / 1000);
  if (now < pending.execute_at) {
    const waitSeconds = pending.execute_at - now;
    if (waitSeconds <= 3) {
      await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000 + 100));
      now = Math.floor(Date.now() / 1000);
    }
    if (now < pending.execute_at) {
      return { ok: false, status: 425, error: 'Grace period has not finished yet.', execute_at: pending.execute_at };
    }
  }

  if (!(await tryAcquirePendingLock(pendingId, now))) {
    pending = await queryOne('SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2', [instanceId, pendingId]);
    if (pending?.status === 'confirmed') {
      return {
        ok: true,
        alreadyConfirmed: true,
        message: `Queued: ${pending.track_name} - ${pending.artist_name}`,
        track: pendingTrackPayload(pending)
      };
    }
    return { ok: false, status: 409, error: 'This queue request is already being processed.' };
  }

  const instance = await loadInstance(instanceId);
  if (!instance) {
    return { ok: false, status: 404, error: 'Instance not found.' };
  }

  try {
    pending = await queryOne('SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2', [instanceId, pendingId]);
    if (!pending || pending.status !== 'pending') {
      if (pending?.status === 'confirmed') {
        return {
          ok: true,
          alreadyConfirmed: true,
          message: `Queued: ${pending.track_name} - ${pending.artist_name}`,
          track: pendingTrackPayload(pending)
        };
      }
      return { ok: false, status: 409, error: 'This queue request is no longer pending.' };
    }

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, pending.fingerprint_id]
    );
    if (!fingerprint) {
      await query('UPDATE pending_queues SET status = $3 WHERE instance_id = $1 AND id = $2', [
        instanceId,
        pendingId,
        'failed'
      ]);
      return { ok: false, status: 400, error: 'Could not fingerprint your device.' };
    }

    await addToQueue(instance, pending.track_uri);

    await query(
      `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, track_name, artist_name, status, timestamp)
       VALUES ($1, $2, $3, $4, $5, 'success', $6)`,
      [instanceId, pending.fingerprint_id, pending.track_id, pending.track_name, pending.artist_name, now]
    );
    await query('UPDATE fingerprints SET last_queue_attempt = $3 WHERE instance_id = $1 AND id = $2', [
      instanceId,
      pending.fingerprint_id,
      now
    ]);

    await applyCooldownAfterSuccess(instanceId, pending.fingerprint_id, fingerprint, now);
    await query('UPDATE pending_queues SET status = $3 WHERE instance_id = $1 AND id = $2', [
      instanceId,
      pendingId,
      'confirmed'
    ]);
    invalidateQueueCache(instanceId);

    return {
      ok: true,
      message: `Queued: ${pending.track_name} - ${pending.artist_name}`,
      track: pendingTrackPayload(pending)
    };
  } catch (error) {
    console.error('Confirm pending queue error:', error);
    await query('UPDATE pending_queues SET status = $3 WHERE instance_id = $1 AND id = $2', [
      instanceId,
      pendingId,
      'failed'
    ]);
    if (pending) {
      await query(
        `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, status, error_message, timestamp)
         VALUES ($1, $2, $3, 'error', $4, $5)`,
        [instanceId, pending.fingerprint_id, pending.track_id, error.message, now]
      );
    }
    return { ok: false, status: 500, error: error.message || 'Failed to queue track' };
  } finally {
    await releasePendingLock(pendingId);
  }
}

async function processExpiredPendingQueues() {
  const now = Math.floor(Date.now() / 1000);
  const expired = await queryMany(
    `SELECT id, instance_id FROM pending_queues WHERE status = 'pending' AND execute_at <= $1`,
    [now]
  );

  for (const row of expired) {
    const key = `${row.instance_id}:${row.id}`;
    if (confirmingPendingIds.has(key)) continue;
    confirmingPendingIds.add(key);
    try {
      await confirmPendingQueue(row.id, row.instance_id);
    } catch (err) {
      console.error('processExpiredPendingQueues error:', err);
    } finally {
      confirmingPendingIds.delete(key);
    }
  }
}

const queueCaches = new Map();
const QUEUE_CACHE_TTL = 20000;

function invalidateQueueCache(instanceId) {
  queueCaches.delete(instanceId);
}

router.get('/current', spotifyPollLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const instance = req.instance;
    const now = Date.now();

    const setup = await getSpotifySetupState(instance);
    if (setup !== 'ready') {
      invalidateQueueCache(instanceId);
      return res.json(unavailableQueue(setup));
    }

    const cached = queueCaches.get(instanceId);
    if (cached && cached.expiry > now) {
      return res.json(cached.data);
    }

    const snapshot = await getQueue(instance);
    const guestRows = await queryMany(
      `SELECT DISTINCT track_id FROM queue_attempts
       WHERE instance_id = $1 AND status = 'success' AND track_id IS NOT NULL`,
      [instanceId]
    );
    const guestQueuedIds = new Set(guestRows.map((r) => r.track_id));

    const queue = {
      currently_playing: snapshot?.currently_playing
        ? { ...snapshot.currently_playing, votable: guestQueuedIds.has(snapshot.currently_playing.id) }
        : null,
      queue: (snapshot?.queue || []).map((t) => ({ ...t, votable: guestQueuedIds.has(t.id) })),
      spotify: { available: true, state: 'ready', message: null }
    };

    queueCaches.set(instanceId, { data: queue, expiry: now + QUEUE_CACHE_TTL });
    res.json(queue);
  } catch (error) {
    const state = spotifyStateFromError(error);
    const cached = queueCaches.get(req.instanceId);
    if (state) {
      if (state === 'unreachable' && cached) return res.json(cached.data);
      invalidateQueueCache(req.instanceId);
      return res.json(unavailableQueue(state));
    }
    console.error('Queue error:', error);
    if (cached) return res.json(cached.data);
    res.status(500).json({ error: 'Failed to get queue' });
  }
});

function sendSpotifyUnavailable(res, error) {
  const state = spotifyStateFromError(error);
  if (!state) return false;
  res.status(503).json({ error: spotifyMessage(state), spotify: { available: false, state } });
  return true;
}

router.post('/search', spotifySearchLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    if ((await getConfig(instanceId, 'queueing_enabled')) === 'false') {
      return res.status(503).json({ error: 'Queueing is currently disabled.' });
    }
    const { query: searchQuery } = req.body;
    if (!searchQuery || searchQuery.trim().length === 0) {
      return res.status(400).json({ error: 'Search query required' });
    }

    let tracks = await searchTracks(req.instance, searchQuery, 10);
    if ((await getConfig(instanceId, 'ban_explicit')) === 'true') {
      tracks = tracks.filter((track) => !track.explicit);
    }
    const allowedIds = await filterSearchTrackIds(
      instanceId,
      tracks.map((t) => t.id).filter(Boolean)
    );
    const allowedSet = new Set(allowedIds);
    tracks = tracks.filter((t) => allowedSet.has(t.id));
    res.json({ tracks });
  } catch (error) {
    if (sendSpotifyUnavailable(res, error)) return;
    console.error('Search error:', error);
    const statusCode = error.message.includes('authentication') ? 401 : 500;
    res.status(statusCode).json({ error: error.message || 'Failed to search tracks' });
  }
});

async function queueTrackImmediately(instance, instanceId, fingerprintId, fingerprint, trackId, trackInfo, now, res) {
  await addToQueue(instance, trackInfo.uri);
  await query(
    `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, track_name, artist_name, status, timestamp)
     VALUES ($1, $2, $3, $4, $5, 'success', $6)`,
    [instanceId, fingerprintId, trackId, trackInfo.name, trackInfo.artists, now]
  );
  await query('UPDATE fingerprints SET last_queue_attempt = $3 WHERE instance_id = $1 AND id = $2', [
    instanceId,
    fingerprintId,
    now
  ]);
  await applyCooldownAfterSuccess(instanceId, fingerprintId, fingerprint, now);
  invalidateQueueCache(instanceId);
  res.json({
    success: true,
    pending: false,
    message: `Queued: ${trackInfo.name} - ${trackInfo.artists}`,
    track: trackInfo
  });
}

router.post('/add', spotifyMutateLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const instance = req.instance;
    if ((await getConfig(instanceId, 'queueing_enabled')) === 'false') {
      return res.status(503).json({ error: 'Queueing is currently disabled.' });
    }

    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) {
      return res.status(400).json({ error: 'Could not fingerprint your device.' });
    }

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (!fingerprint) {
      return res.status(400).json({ error: 'Could not fingerprint your device.' });
    }

    const authReq = await getGuestAuthRequirements(fingerprint, instanceId);
    if (authReq.authRequired) return sendAuthRequiredResponse(res, authReq);

    const allowlist = await assertGuestAllowlist(instanceId, fingerprint);
    if (!allowlist.ok) {
      return res.status(403).json({ error: allowlist.error, guest_whitelist_blocked: true });
    }

    if ((await getConfig(instanceId, 'require_username')) === 'true' && !fingerprint.username) {
      return res.status(400).json({
        error: 'Username is required. Please refresh the page and enter your username.'
      });
    }

    if (fingerprint.status === 'blocked') {
      const now = Math.floor(Date.now() / 1000);
      await query(
        `INSERT INTO queue_attempts (instance_id, fingerprint_id, status, error_message, timestamp)
         VALUES ($1, $2, 'blocked', 'Device blocked', $3)`,
        [instanceId, fingerprintId, now]
      );
      return res.status(403).json({ error: 'This device is blocked from queueing songs.' });
    }

    const cooldownEnabled = (await getConfig(instanceId, 'fingerprinting_enabled')) === 'true';
    const now = Math.floor(Date.now() / 1000);
    const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);

    if (cooldownEnabled && cooldownIds.length > 0) {
      const maxCooldown = await queryOne(
        `SELECT MAX(cooldown_expires) AS mx FROM fingerprints
         WHERE instance_id = $1 AND id = ANY($2::text[]) AND cooldown_expires > $3`,
        [instanceId, cooldownIds, now]
      );
      if (maxCooldown?.mx) {
        const remaining = maxCooldown.mx - now;
        await query(
          `INSERT INTO queue_attempts (instance_id, fingerprint_id, status, error_message, timestamp)
           VALUES ($1, $2, 'rate_limited', 'Cooldown active', $3)`,
          [instanceId, fingerprintId, now]
        );
        return res.status(429).json({
          error: 'Please wait before queueing another song!',
          cooldown_remaining: remaining
        });
      }
    }

    if (cooldownEnabled && cooldownIds.length > 0) {
      const songsBeforeCooldown = parseInt((await getConfig(instanceId, 'songs_before_cooldown')) || '1', 10);
      const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
      const cooldownWindowStart = now - cooldownDuration;
      const recentQueues = await queryOne(
        `SELECT COUNT(*)::int AS count FROM queue_attempts
         WHERE instance_id = $1 AND fingerprint_id = ANY($2::text[]) AND status = 'success' AND timestamp > $3`,
        [instanceId, cooldownIds, cooldownWindowStart]
      );
      const recentQueueCount = recentQueues ? recentQueues.count : 0;
      if (recentQueueCount >= songsBeforeCooldown) {
        const cooldownExpires = now + cooldownDuration;
        await query(
          `UPDATE fingerprints SET cooldown_expires = $3 WHERE instance_id = $1 AND id = ANY($2::text[])`,
          [instanceId, cooldownIds, cooldownExpires]
        );
        await query(
          `INSERT INTO queue_attempts (instance_id, fingerprint_id, status, error_message, timestamp)
           VALUES ($1, $2, 'rate_limited', 'Cooldown limit reached', $3)`,
          [instanceId, fingerprintId, now]
        );
        return res.status(429).json({
          error: `You've reached the limit of ${songsBeforeCooldown} song${songsBeforeCooldown > 1 ? 's' : ''} before cooldown. Please wait!`,
          cooldown_remaining: cooldownDuration
        });
      }
    }

    const existingPending = await queryOne(
      `SELECT id FROM pending_queues WHERE instance_id = $1 AND fingerprint_id = $2 AND status = 'pending'`,
      [instanceId, fingerprintId]
    );
    if (existingPending) {
      return res.status(409).json({
        error: 'You already have a song waiting to be queued. Cancel it or wait for it to finish.'
      });
    }

    let trackId = req.body.track_id;
    if (!trackId && req.body.track_url) {
      trackId = parseSpotifyUrl(req.body.track_url);
      if (!trackId) {
        return res.status(400).json({
          error:
            'Invalid Spotify URL. Use format: https://open.spotify.com/track/TRACK_ID or spotify:track:TRACK_ID'
        });
      }
    }
    if (!trackId) return res.status(400).json({ error: 'Track ID or URL required' });

    const banned = await queryOne(
      'SELECT * FROM banned_tracks WHERE instance_id = $1 AND track_id = $2',
      [instanceId, trackId]
    );
    if (banned) {
      await query(
        `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, status, error_message, timestamp)
         VALUES ($1, $2, $3, 'banned', 'Track banned', $4)`,
        [instanceId, fingerprintId, trackId, now]
      );
      return res.status(403).json({ error: 'This song is not allowed.' });
    }

    const songListCheck = await isTrackAllowedBySongLists(instanceId, trackId);
    if (!songListCheck.allowed) {
      return res.status(403).json({
        error: songListCheck.reason === 'whitelist' ? 'This song is not on the allow list.' : 'This song is blocked.'
      });
    }

    const trackInfo = await getTrack(instance, trackId);
    if ((await getConfig(instanceId, 'ban_explicit')) === 'true' && trackInfo.explicit) {
      await query(
        `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, track_name, artist_name, status, error_message, timestamp)
         VALUES ($1, $2, $3, $4, $5, 'blocked', 'Explicit content not allowed', $6)`,
        [instanceId, fingerprintId, trackId, trackInfo.name, trackInfo.artists, now]
      );
      return res.status(403).json({ error: 'Explicit songs are not allowed.' });
    }

    if (!(await isGracePeriodEnabled(instanceId))) {
      return await queueTrackImmediately(instance, instanceId, fingerprintId, fingerprint, trackId, trackInfo, now, res);
    }

    const graceSeconds = await getGracePeriodSeconds(instanceId);
    const executeAt = now + graceSeconds;
    const pendingId = crypto.randomBytes(8).toString('hex');
    await query(
      `INSERT INTO pending_queues (id, instance_id, fingerprint_id, track_id, track_name, artist_name, album_art, track_uri, status, execute_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)`,
      [
        pendingId,
        instanceId,
        fingerprintId,
        trackId,
        trackInfo.name,
        trackInfo.artists,
        trackInfo.album_art || null,
        trackInfo.uri,
        executeAt,
        now
      ]
    );

    res.json({
      success: true,
      pending: true,
      pending_id: pendingId,
      execute_at: executeAt,
      grace_seconds: graceSeconds,
      message: `Adding in ${graceSeconds}s. Cancel if you changed your mind`,
      track: trackInfo
    });
  } catch (error) {
    if (sendSpotifyUnavailable(res, error)) return;
    console.error('Queue error:', error);
    const fingerprintId = resolveGuestFingerprint(req);
    const trackId = req.body.track_id;
    const now = Math.floor(Date.now() / 1000);
    if (fingerprintId) {
      await query(
        `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, status, error_message, timestamp)
         VALUES ($1, $2, $3, 'error', $4, $5)`,
        [req.instanceId, fingerprintId, trackId || null, error.message, now]
      ).catch(() => {});
    }
    res.status(500).json({ error: error.message || 'Failed to queue track' });
  }
});

router.get('/pending/:pendingId', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const pendingId = req.params.pendingId;
    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) return res.status(400).json({ error: 'Could not fingerprint your device.' });

    let pending = await queryOne(
      'SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2',
      [instanceId, pendingId]
    );
    if (!pending) return res.status(404).json({ error: 'Pending queue not found.' });
    if (pending.fingerprint_id !== fingerprintId) {
      return res.status(403).json({ error: 'Not allowed to view this queue request.' });
    }

    const now = Math.floor(Date.now() / 1000);
    if (pending.status === 'pending' && now >= pending.execute_at) {
      await confirmPendingQueue(pendingId, instanceId);
      pending = await queryOne(
        'SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2',
        [instanceId, pendingId]
      );
    }

    const track = pendingTrackPayload(pending);
    const message =
      pending.status === 'confirmed' ? `Queued: ${pending.track_name} - ${pending.artist_name}` : undefined;
    res.json({ status: pending.status, execute_at: pending.execute_at, track, message });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/cancel/:pendingId', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const pendingId = req.params.pendingId;
    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) return res.status(400).json({ error: 'Could not fingerprint your device.' });

    const pending = await queryOne(
      'SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2',
      [instanceId, pendingId]
    );
    if (!pending) return res.status(404).json({ error: 'Pending queue not found.' });
    if (pending.fingerprint_id !== fingerprintId) {
      return res.status(403).json({ error: 'Not allowed to cancel this queue request.' });
    }
    if (pending.status === 'cancelled') {
      return res.json({ success: true, message: 'Queue request cancelled.' });
    }
    if (pending.status !== 'pending') {
      return res.status(409).json({ error: 'This queue request can no longer be cancelled.' });
    }

    const now = Math.floor(Date.now() / 1000);
    if (now >= pending.execute_at) {
      return res.status(409).json({ error: 'Grace period has ended. The song may already be queued.' });
    }

    await query('UPDATE pending_queues SET status = $3 WHERE instance_id = $1 AND id = $2', [
      instanceId,
      pendingId,
      'cancelled'
    ]);
    res.json({ success: true, message: 'Queue request cancelled. Your queue slot was restored.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/confirm/:pendingId', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const pendingId = req.params.pendingId;
    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) return res.status(400).json({ error: 'Could not fingerprint your device.' });

    const pending = await queryOne(
      'SELECT * FROM pending_queues WHERE instance_id = $1 AND id = $2',
      [instanceId, pendingId]
    );
    if (!pending) return res.status(404).json({ error: 'Pending queue not found.' });
    if (pending.fingerprint_id !== fingerprintId) {
      return res.status(403).json({ error: 'Not allowed to confirm this queue request.' });
    }

    const result = await confirmPendingQueue(pendingId, instanceId);
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error, execute_at: result.execute_at });
    }

    res.json({ success: true, pending: false, message: result.message, track: result.track });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/vote', guestVoteLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    if ((await getConfig(instanceId, 'voting_enabled')) !== 'true') {
      return res.status(503).json({ error: 'Voting is currently disabled.' });
    }

    const { track_id, direction: dir } = req.body;
    const fingerprintId = resolveGuestFingerprint(req);
    const downvoteEnabled = (await getConfig(instanceId, 'voting_downvote_enabled')) !== 'false';
    if (!track_id || !fingerprintId) {
      return res.status(400).json({ error: 'Track ID and fingerprint required' });
    }

    const direction = dir === -1 ? -1 : 1;
    if (dir === -1 && !downvoteEnabled) {
      return res.status(400).json({ error: 'Downvotes are disabled.' });
    }

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (!fingerprint) return res.status(400).json({ error: 'Invalid fingerprint' });

    const authReq = await getGuestAuthRequirements(fingerprint, instanceId);
    if (authReq.authRequired) return sendAuthRequiredResponse(res, authReq);

    const guestQueued = await queryOne(
      `SELECT 1 AS ok FROM queue_attempts WHERE instance_id = $1 AND track_id = $2 AND status = 'success' LIMIT 1`,
      [instanceId, track_id]
    );
    if (!guestQueued) {
      return res.status(400).json({ error: 'Voting is only available for songs queued by guests.' });
    }

    const existing = await queryOne(
      'SELECT id, direction FROM votes WHERE instance_id = $1 AND track_id = $2 AND fingerprint_id = $3',
      [instanceId, track_id, fingerprintId]
    );
    const voteNow = Math.floor(Date.now() / 1000);

    if (existing) {
      if (existing.direction === direction) {
        await query(
          'DELETE FROM votes WHERE instance_id = $1 AND track_id = $2 AND fingerprint_id = $3',
          [instanceId, track_id, fingerprintId]
        );
      } else {
        await query(
          'UPDATE votes SET direction = $4 WHERE instance_id = $1 AND track_id = $2 AND fingerprint_id = $3',
          [instanceId, track_id, fingerprintId, direction]
        );
      }
    } else {
      await query(
        `INSERT INTO votes (instance_id, track_id, fingerprint_id, direction, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [instanceId, track_id, fingerprintId, direction, voteNow]
      );
    }

    const net = await queryOne(
      'SELECT COALESCE(SUM(direction), 0)::int AS net FROM votes WHERE instance_id = $1 AND track_id = $2',
      [instanceId, track_id]
    );
    let userVote = direction;
    if (existing && existing.direction === direction) {
      userVote = null;
    }
    res.json({ userVote, votes: net?.net ?? 0 });
  } catch (error) {
    console.error('Vote error:', error);
    res.status(500).json({ error: 'Failed to vote' });
  }
});

router.get('/votes', guestVotesPollLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const fingerprintId = resolveGuestFingerprint(req);
    const votingEnabled = (await getConfig(instanceId, 'voting_enabled')) === 'true';
    const downvoteEnabled = (await getConfig(instanceId, 'voting_downvote_enabled')) !== 'false';

    if (!votingEnabled) {
      return res.json({ votes: {}, userVotes: {}, enabled: false, downvoteEnabled: false });
    }

    const voteCounts = await queryMany(
      'SELECT track_id, COALESCE(SUM(direction), 0)::int AS net FROM votes WHERE instance_id = $1 GROUP BY track_id',
      [instanceId]
    );
    const votes = {};
    voteCounts.forEach((row) => {
      votes[row.track_id] = row.net;
    });

    let userVotes = {};
    if (fingerprintId) {
      const rows = await queryMany(
        'SELECT track_id, direction FROM votes WHERE instance_id = $1 AND fingerprint_id = $2',
        [instanceId, fingerprintId]
      );
      rows.forEach((row) => {
        userVotes[row.track_id] = row.direction;
      });
    }

    res.json({ votes, userVotes, enabled: true, downvoteEnabled });
  } catch (error) {
    console.error('Get votes error:', error);
    res.json({ votes: {}, userVotes: {} });
  }
});

module.exports = router;
module.exports.processExpiredPendingQueues = processExpiredPendingQueues;