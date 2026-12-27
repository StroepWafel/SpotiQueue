const { queryOne } = require('../db/pool');
const { getUserSetting, getPlatformSetting } = require('./config');
const {
  DEFAULT_INSTANCE_ID_KEY,
  resolveSlugFromCandidates,
  rootRedirectPath
} = require('./defaultQueueRedirectLogic');

async function loadPreferredInstance({ userId, preferredId }) {
  if (!preferredId) return null;
  if (userId) {
    return queryOne(
      `SELECT slug FROM instances
       WHERE id = $1 AND owner_user_id = $2 AND status = 'active'`,
      [preferredId, userId]
    );
  }
  return queryOne(
    `SELECT slug FROM instances WHERE id = $1 AND status = 'active'`,
    [preferredId]
  );
}

async function loadOldestActiveInstance({ userId }) {
  if (userId) {
    return queryOne(
      `SELECT slug FROM instances
       WHERE owner_user_id = $1 AND status = 'active'
       ORDER BY created_at ASC LIMIT 1`,
      [userId]
    );
  }
  return queryOne(
    `SELECT slug FROM instances WHERE status = 'active' ORDER BY created_at ASC LIMIT 1`
  );
}

/**
 * Resolve default guest queue slug for `/` redirect.
 * @param {{ userId?: string | null }} [options]
 * @returns {Promise<string | null>}
 */
async function resolveDefaultQueueSlug({ userId = null } = {}) {
  const preferredId = userId
    ? await getUserSetting(userId, DEFAULT_INSTANCE_ID_KEY)
    : await getPlatformSetting(DEFAULT_INSTANCE_ID_KEY);

  const [preferred, oldest] = await Promise.all([
    loadPreferredInstance({ userId, preferredId }),
    loadOldestActiveInstance({ userId })
  ]);

  return resolveSlugFromCandidates({ preferred, oldest });
}

/**
 * @param {import('express').Request} req
 */
async function getRootRedirectTarget(req) {
  const userId = req.session?.userId || null;
  const slug = await resolveDefaultQueueSlug({ userId });
  return rootRedirectPath(slug);
}

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function handleRootRedirect(req, res) {
  const target = await getRootRedirectTarget(req);
  return res.redirect(302, target);
}

/**
 * @param {import('express').Express} app
 */
function registerRootRedirectRoutes(app) {
  app.get('/api/public/root-redirect', async (req, res, next) => {
    try {
      const redirect = await getRootRedirectTarget(req);
      res.json({ redirect });
    } catch (err) {
      next(err);
    }
  });

  app.get('/', async (req, res, next) => {
    try {
      await handleRootRedirect(req, res);
    } catch (err) {
      next(err);
    }
  });
}

module.exports = {
  DEFAULT_INSTANCE_ID_KEY,
  resolveSlugFromCandidates,
  rootRedirectPath,
  resolveDefaultQueueSlug,
  getRootRedirectTarget,
  handleRootRedirect,
  registerRootRedirectRoutes
};