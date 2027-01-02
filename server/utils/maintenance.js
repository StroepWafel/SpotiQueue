const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '../..');
const FLAG_PATH = path.join(REPO_ROOT, '.maintenance');

const HTML_CANDIDATES = [path.join(REPO_ROOT, 'server/static/maintenance.html')];

const HTML_FALLBACK = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>SpotiQueue is updating</title></head><body style="margin:0;min-height:100dvh;display:grid;place-items:center;padding:1.5rem;font-family:system-ui,sans-serif;background:#0a0f0d;color:#f3f6f4"><main style="max-width:28rem;border:1px solid rgba(255,255,255,.08);border-radius:1rem;background:#101814;padding:1.75rem 1.5rem;text-align:center"><h1 style="margin:0 0 .75rem;font-size:1.5rem">SpotiQueue is updating</h1><p style="margin:0;line-height:1.55;color:#9aa8a0">We are deploying a quick update. Please try again in a couple of minutes. This should not take long.</p></main></body></html>`;

let cached = { at: 0, active: false, html: null };

function readMaintenanceHtml() {
  if (cached.html) return cached.html;
  for (const candidate of HTML_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        cached.html = fs.readFileSync(candidate, 'utf8');
        return cached.html;
      }
    } catch {
      /* try next candidate */
    }
  }
  cached.html = HTML_FALLBACK;
  return cached.html;
}

function resetMaintenanceCache() {
  cached = { at: 0, active: false, html: cached.html };
}

function isMaintenanceMode() {
  const now = Date.now();
  if (now - cached.at < 1000) return cached.active;
  cached.at = now;
  try {
    cached.active = fs.existsSync(FLAG_PATH);
  } catch {
    cached.active = process.env.MAINTENANCE_MODE === '1' || process.env.MAINTENANCE_MODE === 'true';
  }
  if (!cached.active) {
    cached.active = process.env.MAINTENANCE_MODE === '1' || process.env.MAINTENANCE_MODE === 'true';
  }
  return cached.active;
}

function markMaintenanceResponse(res) {
  res.locals.spotiqueueMaintenanceResponse = true;
}

/** Platform API and per-queue API paths both answer with JSON. */
function isApiPath(pathname) {
  return /^\/api(\/|$)/.test(pathname) || /^\/[^/]+\/api(\/|$)/.test(pathname);
}

function maintenanceMiddleware(req, res, next) {
  if (!isMaintenanceMode()) return next();

  if (req.path === '/api/health') {
    markMaintenanceResponse(res);
    return res.status(503).json({
      ok: false,
      maintenance: true,
      error: 'SpotiQueue is updating. Please try again in a couple of minutes.'
    });
  }

  if (req.path === '/api/status') {
    const { sendStatusResponse } = require('./statusReport');
    markMaintenanceResponse(res);
    return sendStatusResponse(req, res);
  }

  if (req.path === '/maintenance.html') {
    markMaintenanceResponse(res);
    res.status(503);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(readMaintenanceHtml());
  }

  if (isApiPath(req.path)) {
    markMaintenanceResponse(res);
    return res.status(503).json({
      error: 'SpotiQueue is updating. Please try again in a couple of minutes.',
      code: 'maintenance',
      maintenance: true
    });
  }

  const returnTo = encodeURIComponent(req.originalUrl || '/');
  markMaintenanceResponse(res);
  return res.redirect(302, `/maintenance.html?return=${returnTo}`);
}

function sendMaintenancePage(res, { status = 503 } = {}) {
  res.status(status);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(readMaintenanceHtml());
}

module.exports = {
  FLAG_PATH,
  HTML_CANDIDATES,
  isApiPath,
  isMaintenanceMode,
  maintenanceMiddleware,
  readMaintenanceHtml,
  resetMaintenanceCache,
  sendMaintenancePage
};
