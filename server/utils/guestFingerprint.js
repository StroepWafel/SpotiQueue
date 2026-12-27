const crypto = require('crypto');

const FINGERPRINT_COOKIE = 'fingerprint_id';
const FINGERPRINT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/** The guest device id comes only from the cookie. Body and query ids are ignored. */
function resolveGuestFingerprint(req) {
  const value = req.cookies?.[FINGERPRINT_COOKIE];
  if (typeof value !== 'string' || !value || value.length > 128) return null;
  return value;
}

function newGuestFingerprintId() {
  return crypto.randomBytes(16).toString('hex');
}

/** Secure follows the connection so the cookie still works over plain HTTP on a LAN. */
function setGuestFingerprintCookie(res, fingerprintId) {
  res.cookie(FINGERPRINT_COOKIE, fingerprintId, {
    httpOnly: true,
    maxAge: FINGERPRINT_MAX_AGE_MS,
    sameSite: 'lax',
    secure: !!res.req?.secure,
    path: '/'
  });
}

module.exports = { resolveGuestFingerprint, newGuestFingerprintId, setGuestFingerprintCookie };
