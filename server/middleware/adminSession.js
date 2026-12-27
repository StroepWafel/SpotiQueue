const { queryOne } = require('../db/pool');

async function userOwnsInstance(userId, instanceId) {
  if (!userId || !instanceId) return false;
  const row = await queryOne(
    'SELECT 1 AS ok FROM instances WHERE id = $1 AND owner_user_id = $2 AND status = $3',
    [instanceId, userId, 'active']
  );
  return !!row;
}

function hasLegacyAdminSession(req, instanceId) {
  if (!req.session || req.session.adminAuthenticated !== true) return false;
  if (instanceId && req.session.adminInstanceId && req.session.adminInstanceId !== instanceId) {
    return false;
  }
  return true;
}

async function resolveAdminAuth(req) {
  const instanceId = req.instanceId;
  if (hasLegacyAdminSession(req, instanceId)) {
    return { authenticated: true, authMethod: 'password' };
  }
  if (req.session?.userId && (await userOwnsInstance(req.session.userId, instanceId))) {
    return { authenticated: true, authMethod: 'platform' };
  }
  return { authenticated: false, authMethod: null };
}

async function requireAdminSession(req, res, next) {
  try {
    const auth = await resolveAdminAuth(req);
    if (!auth.authenticated) {
      return res.status(401).json({ error: 'Unauthorized', authenticated: false });
    }
    req.adminAuthMethod = auth.authMethod;
    return next();
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Authorization failed' });
  }
}

module.exports = {
  requireAdminSession,
  resolveAdminAuth,
  userOwnsInstance,
  hasLegacyAdminSession
};