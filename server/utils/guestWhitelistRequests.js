const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');

function formatDeviceDisplayId(id) {
  const raw = String(id || '');
  if (raw.length <= 16) return raw;
  return `${raw.slice(0, 16)}…`;
}

async function countPending(instanceId) {
  const row = await queryOne(
    `SELECT COUNT(*)::int AS c FROM guest_whitelist_requests
     WHERE instance_id = $1 AND status = 'pending'`,
    [instanceId]
  );
  return row?.c || 0;
}

async function getPendingForDevice(instanceId, fingerprintId) {
  return queryOne(
    `SELECT id, status, created_at FROM guest_whitelist_requests
     WHERE instance_id = $1 AND fingerprint_id = $2 AND status = 'pending'`,
    [instanceId, fingerprintId]
  );
}

async function createRequest(instanceId, { fingerprintId, guestIdentityId, message }) {
  const id = crypto.randomBytes(8).toString('hex');
  const note = typeof message === 'string' ? message.trim().slice(0, 300) : null;
  try {
    await query(
      `INSERT INTO guest_whitelist_requests (id, instance_id, fingerprint_id, guest_identity_id, message, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')`,
      [id, instanceId, fingerprintId, guestIdentityId || null, note || null]
    );
    return { id, created: true };
  } catch (err) {
    if (err.code === '23505') {
      const existing = await getPendingForDevice(instanceId, fingerprintId);
      return { id: existing?.id, created: false, alreadyPending: true };
    }
    throw err;
  }
}

async function listRequests(instanceId, status = 'pending') {
  const st = ['pending', 'approved', 'denied'].includes(status) ? status : 'pending';
  const result = await query(
    `SELECT r.id, r.fingerprint_id, r.guest_identity_id, r.message, r.status, r.created_at, r.resolved_at,
            f.username AS fingerprint_username
     FROM guest_whitelist_requests r
     LEFT JOIN fingerprints f ON f.instance_id = r.instance_id AND f.id = r.fingerprint_id
     WHERE r.instance_id = $1 AND r.status = $2
     ORDER BY r.created_at ASC`,
    [instanceId, st]
  );
  return result.rows.map((row) => ({
    ...row,
    display_id: row.fingerprint_id ? formatDeviceDisplayId(row.fingerprint_id) : null,
    label:
      (row.fingerprint_username && String(row.fingerprint_username).trim()) ||
      (row.fingerprint_id ? formatDeviceDisplayId(row.fingerprint_id) : 'Guest')
  }));
}

async function resolveRequest(instanceId, requestId, status) {
  const row = await queryOne(
    `SELECT * FROM guest_whitelist_requests
     WHERE instance_id = $1 AND id = $2 AND status = 'pending'`,
    [instanceId, requestId]
  );
  if (!row) return null;
  const now = new Date();
  await query(
    `UPDATE guest_whitelist_requests SET status = $3, resolved_at = $4
     WHERE instance_id = $1 AND id = $2`,
    [instanceId, requestId, status, now]
  );
  return { ...row, status, resolved_at: now };
}

module.exports = {
  countPending,
  getPendingForDevice,
  createRequest,
  listRequests,
  resolveRequest
};
