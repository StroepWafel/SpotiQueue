const logger = require('../utils/logger');

const STATIC_ASSET_PATTERN = /\.(js|css|map|png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot)$/i;

/** Expected during deploy cutover; not an incident. */
function isMaintenancePage503(req, statusCode) {
  if (statusCode !== 503) return false;
  const pathname = String(req.path || (req.originalUrl || req.url || '').split('?')[0] || '');
  return pathname === '/maintenance.html';
}

function isMaintenance503(res, statusCode) {
  if (statusCode !== 503) return false;
  if (res?.locals?.spotiqueueMaintenanceResponse) return true;
  return false;
}

function shouldSkipRequest(req, statusCode, res) {
  const path = req.originalUrl || req.url || '';
  if (path.startsWith('/api/health') || path.startsWith('/api/status')) return true;
  if (isMaintenance503(res, statusCode)) return true;
  if (isMaintenancePage503(req, statusCode)) return true;
  if (process.env.NODE_ENV === 'production' && statusCode < 400 && STATIC_ASSET_PATTERN.test(path.split('?')[0])) {
    return true;
  }
  return false;
}

function requestLoggerMiddleware(req, res, next) {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const status = res.statusCode;

    if (shouldSkipRequest(req, status, res)) return;

    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    logger[level]('http_request', {
      ...logger.requestFields(req),
      status,
      durationMs: Math.round(durationMs)
    });
  });

  next();
}

module.exports = {
  requestLoggerMiddleware,
  isMaintenancePage503,
  isMaintenance503,
  shouldSkipRequest
};
