const { verifyPassword } = require('./password');
const { verifyUserTotpOrBackup } = require('./userTotp');
const { readString } = require('./routeHandler');

/** Check the password and, when 2FA is on, a code. Returns a 401 body or null. */
async function checkReauth(user, body) {
  if (user.password_hash && !(await verifyPassword(body?.password, user.password_hash))) {
    return { error: 'Invalid password', field: 'password' };
  }
  if (user.totp_enabled_at) {
    const totp = await verifyUserTotpOrBackup(user, readString(body?.code, 64).trim());
    if (!totp.ok) return { error: 'Invalid authentication code', field: 'code' };
  }
  return null;
}

module.exports = { checkReauth };
