const { queryOne } = require('../db/pool');
const { isValidInstanceSlug } = require('../utils/domains');
const { adminDisabledMessage } = require('../utils/adminDisabled');
const logger = require('../utils/logger');

async function resolveInstanceBySlug(slug) {
  if (!slug || !isValidInstanceSlug(slug)) return null;
  return queryOne(`SELECT * FROM instances WHERE slug = $1 AND status = 'active'`, [slug.toLowerCase()]);
}

/** True when a queue row exists for the slug, whether active or disabled. */
async function instanceExists(slug) {
  if (!slug || !isValidInstanceSlug(slug)) return false;
  const row = await queryOne('SELECT 1 FROM instances WHERE slug = $1', [slug.toLowerCase()]);
  return !!row;
}

async function instanceResolver(req, res, next) {
  const slug = req.params.instanceSlug;
  if (!slug) return res.status(400).json({ error: 'Instance slug required' });
  if (!isValidInstanceSlug(slug)) {
    return res.status(404).json({ error: 'Instance not found' });
  }
  const instance = await resolveInstanceBySlug(slug);
  if (!instance) {
    const disabled = await queryOne('SELECT * FROM instances WHERE slug = $1 AND status = $2', [slug.toLowerCase(), 'disabled']);
    if (disabled) {
      return res.status(403).json({ error: adminDisabledMessage('queue'), adminDisabled: true });
    }
    logger.warn('instance_not_found', { ...logger.requestFields(req), slug });
    return res.status(404).json({ error: 'Instance not found' });
  }
  req.instance = instance;
  req.instanceId = instance.id;
  req.instanceSlug = instance.slug;
  next();
}

module.exports = { instanceResolver, resolveInstanceBySlug, instanceExists };