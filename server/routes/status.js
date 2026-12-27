const express = require('express');
const { queryOne } = require('../db/pool');
const router = express.Router();

async function probePostgres() {
  try {
    await queryOne('SELECT 1 AS ok');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

router.get('/status', async (_req, res) => {
  try {
    const db = await probePostgres();
    const probes = {
      postgres: db,
      app: { ok: true }
    };
    const allOk = Object.values(probes).every((p) => p.ok);
    res.status(allOk ? 200 : 503).json({
      ok: allOk,
      probes,
      billing: { omitted: true, reason: 'OSS build has no billing integrations' }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;