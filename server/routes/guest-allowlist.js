const express = require('express');
const { query, queryOne, queryMany } = require('../db/pool');
const { requireAdminSession } = require('../middleware/adminSession');

const router = express.Router({ mergeParams: true });

router.use(requireAdminSession);

const VALID_KINDS = new Set(['fingerprint', 'email', 'github_id', 'google_id', 'guest_username']);

router.get('/', async (req, res) => {
  try {
    const rows = await queryMany(
      'SELECT * FROM guest_allowlist WHERE instance_id = $1 ORDER BY created_at DESC',
      [req.instanceId]
    );
    res.json({ entries: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const { kind, value, note } = req.body || {};
    if (!kind || !value) return res.status(400).json({ error: 'kind and value required' });
    if (!VALID_KINDS.has(kind)) return res.status(400).json({ error: 'invalid kind' });
    const row = await queryOne(
      `INSERT INTO guest_allowlist (instance_id, kind, value, note) VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.instanceId, kind, String(value).trim(), note || null]
    );
    res.json({ entry: row });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Entry already exists' });
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const result = await query('DELETE FROM guest_allowlist WHERE instance_id = $1 AND id = $2', [
      req.instanceId,
      req.params.id
    ]);
    if (!result.rowCount) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;