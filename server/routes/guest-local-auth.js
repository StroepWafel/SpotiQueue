const express = require('express');
const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { hashPassword, verifyPassword, validatePasswordStrength } = require('../utils/password');
const { assertGuestAllowlist } = require('../utils/guestWhitelist');

const router = express.Router({ mergeParams: true });

async function isLocalGuestAuthEnabled(instanceId) {
  return (await getConfig(instanceId, 'guest_local_auth_enabled')) === 'true';
}

router.get('/status', async (req, res) => {
  try {
    const enabled = await isLocalGuestAuthEnabled(req.instanceId);
    res.json({ enabled });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    if (!(await isLocalGuestAuthEnabled(instanceId))) {
      return res.status(403).json({ error: 'Local guest accounts are disabled.' });
    }
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'username and password required' });
    const normalized = String(username).trim().toLowerCase();
    if (normalized.length < 2 || normalized.length > 32) {
      return res.status(400).json({ error: 'Username must be 2-32 characters' });
    }
    const strength = validatePasswordStrength(password);
    if (!strength.ok) return res.status(400).json({ error: strength.error });

    const existingName = await queryOne(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND guest_local_username = $2',
      [instanceId, normalized]
    );
    if (existingName) return res.status(409).json({ error: 'Username taken' });

    const fingerprintId = crypto.randomBytes(16).toString('hex');
    const now = Math.floor(Date.now() / 1000);
    const passwordHash = await hashPassword(password);
    await query(
      `INSERT INTO fingerprints (instance_id, id, first_seen, status, username, guest_local_username, password_hash)
       VALUES ($1, $2, $3, 'active', $4, $4, $5)`,
      [instanceId, fingerprintId, now, normalized, passwordHash]
    );

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    const allow = await assertGuestAllowlist(instanceId, fingerprint);
    if (!allow.ok) return res.status(403).json({ error: allow.error, guest_whitelist_blocked: true });

    res.cookie('fingerprint_id', fingerprintId, {
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });
    res.json({ success: true, fingerprint_id: fingerprintId, username: normalized });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    if (!(await isLocalGuestAuthEnabled(instanceId))) {
      return res.status(403).json({ error: 'Local guest accounts are disabled.' });
    }
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'username and password required' });
    const normalized = String(username).trim().toLowerCase();
    const fp = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND guest_local_username = $2',
      [instanceId, normalized]
    );
    if (!fp || !(await verifyPassword(password, fp.password_hash || ''))) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    if (fp.status === 'blocked') return res.status(403).json({ error: 'Device blocked' });

    const allow = await assertGuestAllowlist(instanceId, fp);
    if (!allow.ok) return res.status(403).json({ error: allow.error, guest_whitelist_blocked: true });

    res.cookie('fingerprint_id', fp.id, {
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });
    res.json({ success: true, fingerprint_id: fp.id, username: normalized });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;