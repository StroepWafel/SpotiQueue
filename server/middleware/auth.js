const { queryOne } = require('../db/pool');
const { touchSessionClientMeta } = require('../utils/sessionCookies');
const { adminDisabledMessage } = require('../utils/adminDisabled');
const logger = require('../utils/logger');

function readOnlyAccountPayload() {
  return { error: adminDisabledMessage('account'), readOnly: true, banned: true };
}

async function refreshUserFromDb(req) {
  if (!req.session?.userId) return null;
  const user = await queryOne(
    'SELECT id, email, role, banned_at, email_verified_at, totp_enabled_at, created_at, theme, compact_mode FROM users WHERE id = $1',
    [req.session.userId]
  );
  if (!user) {
    return new Promise((resolve) => {
      req.session.destroy(() => resolve(null));
    });
  }
  req.session.userEmail = user.email;
  req.session.role = user.role;
  req.session.banned = !!user.banned_at;
  req.user = user;
  return { banned: !!user.banned_at, user };
}

async function requirePlatformSession(req, res, next) {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized', authenticated: false });
    }
    const result = await refreshUserFromDb(req);
    if (!result) return res.status(401).json({ error: 'Unauthorized', authenticated: false });
    touchSessionClientMeta(req);
    next();
  } catch (err) {
    next(err);
  }
}

function rejectBannedAccountWrites(req, res, next) {
  if (!req.user?.banned_at) return next();
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  return res.status(403).json(readOnlyAccountPayload());
}

async function requireWritablePlatformSession(req, res, next) {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized', authenticated: false });
    }
    const result = await refreshUserFromDb(req);
    if (!result) return res.status(401).json({ error: 'Unauthorized', authenticated: false });
    if (result.banned) return res.status(403).json(readOnlyAccountPayload());
    touchSessionClientMeta(req);
    next();
  } catch (err) {
    next(err);
  }
}

async function requirePlatformAdmin(req, res, next) {
  try {
    if (!req.session?.userId) return res.status(401).json({ error: 'Unauthorized' });
    const result = await refreshUserFromDb(req);
    if (!result || result.banned || result.user.role !== 'platform_admin') {
      logger.warn('auth_denied', { ...logger.requestFields(req), reason: 'not_platform_admin' });
      return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
  } catch (err) {
    next(err);
  }
}

async function requireInstanceOwner(req, res, next) {
  try {
    if (!req.session?.userId) return res.status(401).json({ error: 'Unauthorized' });
    const result = await refreshUserFromDb(req);
    if (!result || result.banned) return res.status(403).json(readOnlyAccountPayload());
    if (!req.instance) return res.status(404).json({ error: 'Instance not found' });
    if (req.instance.owner_user_id !== result.user.id) return res.status(403).json({ error: 'Forbidden' });
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  refreshUserFromDb,
  requirePlatformSession,
  requireWritablePlatformSession,
  rejectBannedAccountWrites,
  requirePlatformAdmin,
  requireInstanceOwner,
  readOnlyAccountPayload
};