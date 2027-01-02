const { query, queryOne } = require('../db/pool');
const { mergeArtistCounts } = require('./statsArtists');
const { formatDeviceDisplayId } = require('./guestModeration');

/** Aggregate queue activity for the admin Statistics tab. */
async function buildInstanceStats(instanceId, rawRange) {
  const now = Math.floor(Date.now() / 1000);
  const rangeRaw = typeof rawRange === 'string' && rawRange ? rawRange.toLowerCase() : '7d';
  const range = ['24h', '7d', '30d'].includes(rangeRaw) ? rangeRaw : '24h';

  const rangeSeconds = range === '24h' ? 24 * 3600 : range === '7d' ? 7 * 86400 : 30 * 86400;
  const bucketSeconds = range === '24h' ? 3600 : 86400;
  const since = now - rangeSeconds;
  const dayStart = now - (now % 86400);

  const [
    totalDevices,
    activeDevices,
    blockedDevices,
    coolingDown,
    totalAttempts,
    successfulAttempts,
    failedAttempts,
    todayTotal,
    todaySuccessful,
    seriesRows,
    statusRows,
    topTracks,
    uniqueGuestsRow,
    successInRangeRow,
    peakHourRows,
    topArtistsRows,
    topGuestsRows,
    topErrorsRows,
    queueOutcomesRow,
    prequeueRow,
    votesSummaryRow,
    votesTopRows,
    bannedCountRow,
    blockedAttemptsRow,
    devicesNewRow,
    devicesReturningRow,
    depthLiveRow,
    depthSampleRows,
    repeatRows
  ] = await Promise.all([
    queryOne('SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1', [instanceId]),
    queryOne("SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1 AND status = 'active'", [instanceId]),
    queryOne("SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1 AND status = 'blocked'", [instanceId]),
    queryOne('SELECT COUNT(*)::int AS count FROM fingerprints WHERE instance_id = $1 AND cooldown_expires > $2', [instanceId, now]),
    queryOne('SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1', [instanceId]),
    queryOne("SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND status = 'success'", [instanceId]),
    queryOne("SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND status <> 'success'", [instanceId]),
    queryOne(
      'SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND timestamp >= $2',
      [instanceId, dayStart]
    ),
    queryOne(
      "SELECT COUNT(*)::int AS count FROM queue_attempts WHERE instance_id = $1 AND status = 'success' AND timestamp >= $2",
      [instanceId, dayStart]
    ),
    query(
      `SELECT
         (FLOOR(timestamp / $3::float) * $3)::bigint AS t,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'success')::int AS success,
         COUNT(*) FILTER (WHERE status <> 'success')::int AS failed
       FROM queue_attempts
       WHERE instance_id = $1 AND timestamp >= $2
       GROUP BY 1
       ORDER BY 1`,
      [instanceId, since, bucketSeconds]
    ),
    query(
      `SELECT status, COUNT(*)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1 AND timestamp >= $2
       GROUP BY status
       ORDER BY count DESC`,
      [instanceId, since]
    ),
    query(
      `SELECT track_name,
              artist_name,
              MAX(track_id) AS track_id,
              COUNT(*)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1
         AND status = 'success'
         AND track_name IS NOT NULL
         AND timestamp >= $2
       GROUP BY track_name, artist_name
       ORDER BY count DESC
       LIMIT 8`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT COUNT(DISTINCT fingerprint_id)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1 AND timestamp >= $2`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT COUNT(*)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1 AND status = 'success' AND timestamp >= $2`,
      [instanceId, since]
    ),
    query(
      `SELECT EXTRACT(HOUR FROM to_timestamp(timestamp) AT TIME ZONE 'UTC')::int AS hour, COUNT(*)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1 AND timestamp >= $2
       GROUP BY 1
       ORDER BY 1`,
      [instanceId, since]
    ),
    query(
      `SELECT trim(part) AS artist_name, COUNT(*)::int AS count
       FROM queue_attempts qa,
            unnest(string_to_array(qa.artist_name, ',')) AS part
       WHERE qa.instance_id = $1
         AND qa.status = 'success'
         AND qa.artist_name IS NOT NULL
         AND qa.artist_name <> ''
         AND qa.timestamp >= $2
       GROUP BY trim(part)
       HAVING trim(part) <> ''
       ORDER BY count DESC
       LIMIT 8`,
      [instanceId, since]
    ),
    query(
      `SELECT qa.fingerprint_id,
              MAX(f.username) AS username,
              COUNT(*)::int AS count
       FROM queue_attempts qa
       LEFT JOIN fingerprints f
         ON f.instance_id = qa.instance_id AND f.id = qa.fingerprint_id
       WHERE qa.instance_id = $1
         AND qa.status = 'success'
         AND qa.timestamp >= $2
       GROUP BY qa.fingerprint_id
       ORDER BY count DESC
       LIMIT 8`,
      [instanceId, since]
    ),
    query(
      `SELECT COALESCE(NULLIF(error_message, ''), status) AS reason, COUNT(*)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1
         AND status <> 'success'
         AND timestamp >= $2
       GROUP BY 1
       ORDER BY count DESC
       LIMIT 8`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'played')::int AS played,
         COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped,
         COUNT(*) FILTER (WHERE status = 'removed')::int AS removed
       FROM queue_items
       WHERE instance_id = $1
         AND status IN ('played', 'skipped', 'removed')
         AND COALESCE(finished_at, started_at, created_at) >= to_timestamp($2)`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
         COUNT(*) FILTER (WHERE status = 'declined')::int AS declined
       FROM prequeue
       WHERE instance_id = $1 AND created_at >= $2`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT
         COUNT(*) FILTER (WHERE direction = 1)::int AS up,
         COUNT(*) FILTER (WHERE direction = -1)::int AS down,
         COALESCE(SUM(direction), 0)::int AS net
       FROM votes
       WHERE instance_id = $1 AND created_at >= $2`,
      [instanceId, since]
    ),
    query(
      `SELECT v.track_id,
              MAX(qi.track_name) AS track_name,
              MAX(qi.artist_name) AS artist_name,
              SUM(v.direction)::int AS net,
              COUNT(*) FILTER (WHERE v.direction = 1)::int AS up,
              COUNT(*) FILTER (WHERE v.direction = -1)::int AS down
       FROM votes v
       LEFT JOIN LATERAL (
         SELECT track_name, artist_name FROM queue_items
         WHERE instance_id = v.instance_id AND track_id = v.track_id
         ORDER BY created_at DESC LIMIT 1
       ) qi ON true
       WHERE v.instance_id = $1 AND v.created_at >= $2
       GROUP BY v.track_id
       ORDER BY net DESC, up DESC
       LIMIT 8`,
      [instanceId, since]
    ),
    queryOne(
      'SELECT COUNT(*)::int AS count FROM banned_tracks WHERE instance_id = $1',
      [instanceId]
    ),
    queryOne(
      `SELECT COUNT(*)::int AS count
       FROM queue_attempts
       WHERE instance_id = $1
         AND timestamp >= $2
         AND (
           status = 'blocked'
           OR status ILIKE '%ban%'
           OR COALESCE(error_message, '') ILIKE '%not allowed%'
           OR COALESCE(error_message, '') ILIKE '%banned%'
         )`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT COUNT(*)::int AS count
       FROM fingerprints
       WHERE instance_id = $1 AND first_seen >= $2`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT COUNT(DISTINCT qa.fingerprint_id)::int AS count
       FROM queue_attempts qa
       INNER JOIN fingerprints f
         ON f.instance_id = qa.instance_id AND f.id = qa.fingerprint_id
       WHERE qa.instance_id = $1
         AND qa.timestamp >= $2
         AND f.first_seen < $2`,
      [instanceId, since]
    ),
    queryOne(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'handed_off')::int AS handed_off,
         COUNT(*) FILTER (WHERE status = 'playing')::int AS playing
       FROM queue_items
       WHERE instance_id = $1
         AND status IN ('pending', 'handed_off', 'playing')`,
      [instanceId]
    ),
    query(
      `SELECT
         (FLOOR(sampled_at / $3::float) * $3)::bigint AS t,
         AVG(pending)::float AS pending_avg
       FROM queue_depth_samples
       WHERE instance_id = $1 AND sampled_at >= $2
       GROUP BY 1
       ORDER BY 1`,
      [instanceId, since, bucketSeconds]
    ),
    query(
      `SELECT fingerprint_id, track_id, timestamp
       FROM queue_attempts
       WHERE instance_id = $1
         AND status = 'success'
         AND track_id IS NOT NULL
         AND timestamp >= $2
       ORDER BY fingerprint_id, track_id, timestamp`,
      [instanceId, since]
    )
  ]);

  // Per-period counts (rate), never a running total.
  const bucketMap = new Map();
  for (const r of seriesRows.rows || []) {
    let t = Number(r.t);
    if (!Number.isFinite(t)) continue;
    if (t > 1e12) t = Math.floor(t / 1000);
    t = Math.floor(t / bucketSeconds) * bucketSeconds;
    const prev = bucketMap.get(t);
    if (!prev) {
      bucketMap.set(t, {
        t,
        total: Number(r.total) || 0,
        success: Number(r.success) || 0,
        failed: Number(r.failed) || 0
      });
    } else {
      prev.total += Number(r.total) || 0;
      prev.success += Number(r.success) || 0;
      prev.failed += Number(r.failed) || 0;
    }
  }
  const buckets = [];
  const startBucket = Math.floor(since / bucketSeconds) * bucketSeconds;
  for (let t = startBucket; t <= now; t += bucketSeconds) {
    const row = bucketMap.get(t);
    buckets.push({
      t,
      total: row ? row.total : 0,
      success: row ? row.success : 0,
      failed: row ? row.failed : 0
    });
  }

  const payload = {
    today: {
      total: todayTotal.count,
      successful: todaySuccessful.count
    },
    devices: {
      total: totalDevices.count,
      active: activeDevices.count,
      blocked: blockedDevices.count,
      cooling_down: coolingDown.count
    },
    queue_attempts: {
      total: totalAttempts.count,
      successful: successfulAttempts.count,
      failed: failedAttempts.count
    },
    series: {
      range,
      mode: 'rate',
      unit: range === '24h' ? 'hour' : 'day',
      bucketSeconds,
      buckets
    },
    breakdown: {
      by_status: (statusRows.rows || []).map((r) => ({ status: r.status, count: r.count })),
      top_tracks: (topTracks.rows || []).map((r) => ({
        track_id: r.track_id || null,
        track_name: r.track_name,
        artist_name: r.artist_name,
        count: r.count
      }))
    }
  };

  const uniqueGuests = uniqueGuestsRow?.count || 0;
  const successInRange = successInRangeRow?.count || 0;
  const avgSongs =
    uniqueGuests > 0 ? Math.round((successInRange / uniqueGuests) * 10) / 10 : 0;

  const hourMap = new Map();
  for (let h = 0; h < 24; h++) hourMap.set(h, 0);
  for (const r of peakHourRows.rows || []) {
    const hour = Number(r.hour);
    if (hour >= 0 && hour <= 23) hourMap.set(hour, Number(r.count) || 0);
  }
  const peakHours = [...hourMap.entries()].map(([hour, count]) => ({ hour, count }));
  let peakHour = { hour: 0, count: 0 };
  for (const row of peakHours) {
    if (row.count > peakHour.count) peakHour = row;
  }

  let repeatTotal = 0;
  let repeatDupes = 0;
  const seenPairs = new Set();
  for (const r of repeatRows.rows || []) {
    repeatTotal += 1;
    const key = `${r.fingerprint_id}:${r.track_id}`;
    if (seenPairs.has(key)) repeatDupes += 1;
    else seenPairs.add(key);
  }
  const repeatRatePct =
    repeatTotal > 0 ? Math.round((repeatDupes / repeatTotal) * 1000) / 10 : 0;

  const depthMap = new Map();
  for (const r of depthSampleRows.rows || []) {
    let t = Number(r.t);
    if (!Number.isFinite(t)) continue;
    if (t > 1e12) t = Math.floor(t / 1000);
    t = Math.floor(t / bucketSeconds) * bucketSeconds;
    depthMap.set(t, Number(r.pending_avg) || 0);
  }
  const depthSeries = [];
  for (let t = startBucket; t <= now; t += bucketSeconds) {
    depthSeries.push({
      t,
      pending_avg: depthMap.has(t) ? Math.round(depthMap.get(t) * 10) / 10 : 0
    });
  }

  payload.insights = {
    unique_guests: uniqueGuests,
    avg_songs_per_guest: avgSongs,
    peak_hour: peakHour,
    peak_hours: peakHours,
    repeat_rate_pct: repeatRatePct,
    devices_new: devicesNewRow?.count || 0,
    devices_returning: devicesReturningRow?.count || 0
  };

  payload.breakdown = {
    ...payload.breakdown,
    top_artists: mergeArtistCounts(topArtistsRows.rows || []).slice(0, 8),
    top_guests: (topGuestsRows.rows || []).map((r) => ({
      fingerprint_id: r.fingerprint_id,
      display_id: formatDeviceDisplayId(r.fingerprint_id),
      username: r.username || null,
      count: r.count
    })),
    top_errors: (topErrorsRows.rows || []).map((r) => ({
      reason: r.reason,
      count: r.count
    })),
    queue_outcomes: {
      played: queueOutcomesRow?.played || 0,
      skipped: queueOutcomesRow?.skipped || 0,
      removed: queueOutcomesRow?.removed || 0
    },
    prequeue: {
      pending: prequeueRow?.pending || 0,
      approved: prequeueRow?.approved || 0,
      declined: prequeueRow?.declined || 0
    },
    votes: {
      up: votesSummaryRow?.up || 0,
      down: votesSummaryRow?.down || 0,
      net: votesSummaryRow?.net || 0,
      top_tracks: (votesTopRows.rows || []).map((r) => ({
        track_id: r.track_id,
        track_name: r.track_name || r.track_id,
        artist_name: r.artist_name || '',
        net: r.net,
        up: r.up,
        down: r.down
      }))
    },
    bans: {
      banned_track_count: bannedCountRow?.count || 0,
      blocked_attempts: blockedAttemptsRow?.count || 0
    },
    queue_depth_live: {
      pending: depthLiveRow?.pending || 0,
      handed_off: depthLiveRow?.handed_off || 0,
      playing: depthLiveRow?.playing || 0
    },
    queue_depth_series: depthSeries
  };

  return payload;
}

module.exports = { buildInstanceStats };
