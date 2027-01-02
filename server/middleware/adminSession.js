const { queryOne } = require('../db/pool');
const { touchSessionClientMeta } = require('../utils/sessionCookies');
const logger = require('../utils/logger');

async function userOwnsInstance(userId, instanceId) {
  if (!userId || !instanceId) return false;
  const row = await queryOne(
    `SELECT 1 AS ok FROM instances i
     JOIN users u ON u.id = i.owner_user_id
     WHERE i.id = $1 AND i.owner_user_id = $2 AND i.status = 'active' AND u.banned_at IS NULL`,
    [instanceId, userId]
  );
  return !!row;
}

/** Instance admin access comes only from the account session of the queue owner. */
async function resolveAdminAuth(req) {
  const userId = req.session?.userId;
  if (!userId) return { authenticated: false, authMethod: null, signedIn: false };
  if (await userOwnsInstance(userId, req.instanceId)) {
    return { authenticated: true, authMethod: 'platform', signedIn: true };
  }
  return { authenticated: false, authMethod: null, signedIn: true };
}

async function requireAdminSession(req, res, next) {
  try {
    const auth = await resolveAdminAuth(req);
    if (!auth.signedIn) {
      return res.status(401).json({ error: 'Unauthorized', authenticated: false });
    }
    if (!auth.authenticated) {
      return res.status(403).json({ error: 'This account cannot manage this queue', authenticated: false });
    }
    touchSessionClientMeta(req);
    req.adminAuthMethod = auth.authMethod;
    return next();
  } catch (err) {
    logger.error('admin_auth_failed', { ...logger.requestFields(req), ...logger.errorFields(err) });
    return res.status(500).json({ error: 'Authorization failed' });
  }
}

module.exports = {
  requireAdminSession,
  resolveAdminAuth,
  userOwnsInstance
};
