const fs = require('fs');
const path = require('path');
const { queryOne } = require('../db/pool');
const { probeAllIntegrations } = require('./integrationProbes');
const { isMaintenanceMode } = require('./maintenance');
const { isHardenedRuntime } = require('./runtime');
const logger = require('./logger');

const REPO_ROOT = path.join(__dirname, '../..');

const PRODUCTION_SHELLS = [
  { id: 'apex', buildDir: 'client/build', label: 'Guest queue SPA' },
  { id: 'dash', buildDir: 'auth/build', label: 'Dashboard and account SPA' },
  { id: 'instance_admin', buildDir: 'admin/build', label: 'Instance admin SPA' }
];

function serviceOk(extra = {}) {
  return { ok: true, ...extra };
}

function serviceDown(message, extra = {}) {
  return { ok: false, message, ...extra };
}

async function probeDatabase() {
  const start = Date.now();
  try {
    await queryOne('SELECT 1 AS ok');
    return serviceOk({ latencyMs: Date.now() - start });
  } catch (err) {
    return serviceDown(err.message || 'Database query failed', {
      latencyMs: Date.now() - start
    });
  }
}

function probeProductionShells(isProduction) {
  if (!isProduction) {
    return { ok: true, skipped: true, shells: {} };
  }
  const shells = {};
  let allOk = true;
  for (const { id, buildDir } of PRODUCTION_SHELLS) {
    const indexPath = path.join(REPO_ROOT, buildDir, 'index.html');
    let exists = false;
    try {
      exists = fs.existsSync(indexPath);
    } catch {
      exists = false;
    }
    shells[id] = exists ? serviceOk() : serviceDown('index.html missing', { path: indexPath });
    if (!exists) allOk = false;
  }
  return { ok: allOk, shells };
}

/**
 * @param {{ isProduction?: boolean }} opts
 */
async function buildStatusReport(opts = {}) {
  const isProduction = opts.isProduction ?? process.env.NODE_ENV === 'production';
  const maintenance = isMaintenanceMode();
  const hardened = isHardenedRuntime();

  const [database, integrations, shellsResult] = await Promise.all([
    probeDatabase(),
    probeAllIntegrations(),
    Promise.resolve(probeProductionShells(isProduction))
  ]);

  const services = {
    api: serviceOk(),
    database,
    ...integrations,
    shells: shellsResult
  };

  const criticalOk = database.ok && shellsResult.ok;
  const ok = criticalOk && !maintenance;

  const payload = {
    ok,
    maintenance,
    mode: isProduction ? 'production' : 'development',
    hardened,
    checkedAt: new Date().toISOString(),
    services
  };

  if (maintenance) {
    payload.error = 'SpotiQueue is updating. Please try again in a couple of minutes.';
  } else if (!criticalOk) {
    const failed = [];
    if (!database.ok) failed.push('database');
    if (isProduction && !shellsResult.ok) failed.push('shells');
    payload.error = `Service check failed: ${failed.join(', ')}`;
  }

  return payload;
}

async function sendStatusResponse(req, res) {
  try {
    const payload = await buildStatusReport({ isProduction: process.env.NODE_ENV === 'production' });
    const status = payload.ok ? 200 : 503;
    return res.status(status).json(payload);
  } catch (err) {
    logger.error('status_report_failed', {
      ...logger.requestFields(req),
      ...logger.errorFields(err)
    });
    if (!res.headersSent) {
      return res.status(500).json({ ok: false, error: 'Could not build status report' });
    }
    return undefined;
  }
}

module.exports = {
  PRODUCTION_SHELLS,
  probeDatabase,
  probeProductionShells,
  buildStatusReport,
  sendStatusResponse
};
