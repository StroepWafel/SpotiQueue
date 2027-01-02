const { query } = require('../db/pool');
const logger = require('./logger');

/**
 * Update the device row shown as "Last Activity" in admin (column last_queue_attempt).
 * @param {number} [now] Unix seconds
 */
async function touchFingerprintLastActivity(instanceId, fingerprintId, now = Math.floor(Date.now() / 1000)) {
  if (!instanceId || !fingerprintId) return;
  await query(
    'UPDATE fingerprints SET last_queue_attempt = $3 WHERE instance_id = $1 AND id = $2',
    [instanceId, fingerprintId, now]
  );
}

const GUEST_ACTIVITY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Guest queue client routes that should bump last activity. Owner/admin actions on the
 * same mount (instance prequeue approve, /admin) are excluded.
 * @param {import('express').Request} req
 * @returns {boolean}
 */
function shouldRecordGuestFingerprintActivity(req) {
  if (!GUEST_ACTIVITY_METHODS.has(req.method)) return false;
  const path = req.path || '';
  if (path.startsWith('/admin')) return false;
  if (path.startsWith('/auth')) return false;
  if (path.startsWith('/config')) return false;
  if (path.startsWith('/prequeue/') && path !== '/prequeue/submit') return false;
  return true;
}

/**
 * Express middleware: after the response, record guest device activity when a fingerprint is known.
 */
function recordGuestFingerprintActivityMiddleware(req, res, next) {
  if (!req.instance?.id || !shouldRecordGuestFingerprintActivity(req)) {
    return next();
  }

  res.on('finish', () => {
    if (res.statusCode >= 500) return;
    const { resolveGuestFingerprint } = require('./guestFingerprint');
    const fingerprintId = res.locals.guestFingerprintId || resolveGuestFingerprint(req);
    if (!fingerprintId) return;
    touchFingerprintLastActivity(req.instance.id, fingerprintId).catch((err) => {
      logger.warn('fingerprint_activity_touch_failed', {
        ...logger.requestFields(req),
        fingerprintId,
        ...logger.errorFields(err)
      });
    });
  });

  next();
}

module.exports = {
  touchFingerprintLastActivity,
  shouldRecordGuestFingerprintActivity,
  recordGuestFingerprintActivityMiddleware
};
