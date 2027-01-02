const { query, queryOne } = require('../db/pool');
const { getConfig } = require('./config');
const { getCooldownFingerprintIds } = require('../routes/queue');
const { upsertManualBan } = require('./songLists');

function formatDeviceDisplayId(id) {
  const raw = String(id || '');
  if (raw.length <= 16) return raw;
  return `${raw.slice(0, 16)}…`;
}

function resolveGuestLabel(fingerprint, fingerprintId) {
  if (!fingerprintId) return null;
  const username = String(fingerprint?.username || '').trim();
  if (username) return username;
  const displayId = String(fingerprint?.display_id || '').trim();
  if (displayId) return displayId;
  return formatDeviceDisplayId(fingerprintId);
}

async function loadFingerprintMap(instanceId, fingerprintIds) {
  const ids = [...new Set(fingerprintIds.filter(Boolean))];
  const map = new Map();
  if (!ids.length) return map;
  const result = await query(
    `SELECT id, username
     FROM fingerprints
     WHERE instance_id = $1 AND id = ANY($2::text[])`,
    [instanceId, ids]
  );
  for (const row of result.rows) map.set(row.id, row);
  return map;
}

function guestFieldsForFingerprint(fingerprintMap, fingerprintId) {
  if (!fingerprintId) {
    return { guest_label: null, display_id: null };
  }
  const fp = fingerprintMap.get(fingerprintId);
  return {
    guest_label: resolveGuestLabel(fp, fingerprintId),
    display_id: fp?.display_id || formatDeviceDisplayId(fingerprintId)
  };
}

async function getPendingQueueItem(instanceId, queueItemId) {
  return queryOne(
    `SELECT * FROM queue_items
     WHERE instance_id = $1 AND id = $2 AND status = 'pending'`,
    [instanceId, queueItemId]
  );
}

async function banTrackForInstance(
  instanceId,
  { trackId, trackName, artistName, albumArt, reason }
) {
  await upsertManualBan(instanceId, {
    trackId,
    trackName,
    artistName,
    albumArt,
    reason: reason || 'Banned from queue'
  });
  return { message: `Banned: ${trackName || 'track'}` };
}

async function blockDeviceForInstance(instanceId, fingerprintId) {
  if (!fingerprintId) {
    const err = new Error('No device on this request');
    err.status = 400;
    throw err;
  }
  await query(
    `UPDATE fingerprints SET status = 'blocked' WHERE instance_id = $1 AND id = $2`,
    [instanceId, fingerprintId]
  );
  return { message: 'Device blocked' };
}

async function forceCooldownForFingerprint(instanceId, fingerprintId) {
  if (!fingerprintId) {
    const err = new Error('No device on this request');
    err.status = 400;
    throw err;
  }
  const fingerprint = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, fingerprintId]
  );
  if (!fingerprint) {
    const err = new Error('Device not found');
    err.status = 404;
    throw err;
  }

  const now = Math.floor(Date.now() / 1000);
  const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
  const cooldownExpires = now + cooldownDuration;
  const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);
  const placeholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
  await query(
    `UPDATE fingerprints SET cooldown_expires = $2
     WHERE instance_id = $1 AND id IN (${placeholders})`,
    [instanceId, cooldownExpires, ...cooldownIds]
  );
  return {
    message: 'Cooldown started',
    cooldown_remaining: cooldownDuration
  };
}

module.exports = {
  formatDeviceDisplayId,
  resolveGuestLabel,
  loadFingerprintMap,
  guestFieldsForFingerprint,
  getPendingQueueItem,
  banTrackForInstance,
  blockDeviceForInstance,
  forceCooldownForFingerprint
};
