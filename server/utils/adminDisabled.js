const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@localhost';

function adminDisabledMessage(thing) {
  const label = String(thing || 'resource').trim() || 'resource';
  return `This ${label} has been disabled. Contact ${SUPPORT_EMAIL} if this was unexpected.`;
}

function accountAccessError(user) {
  if (user?.banned_at) return adminDisabledMessage('account');
  return 'Account unavailable';
}

module.exports = { SUPPORT_EMAIL, adminDisabledMessage, accountAccessError };