const crypto = require('crypto');

function hashBinderToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

module.exports = { hashBinderToken };