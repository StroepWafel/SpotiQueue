const { query, queryOne } = require('../db/pool');
const { seedDefaultInstanceConfig } = require('../db');
const { isValidInstanceSlug } = require('./domains');
const { getAccountOrigin } = require('./domains');
const logger = require('./logger');
const { hasSpotifyConnection } = require('./spotifyAppCredentials');

async function createOwnedInstance({ user, slug, displayName, req }) {
  if (!user?.id) {
    const err = new Error('Not authenticated');
    err.status = 401;
    throw err;
  }

  const normalizedSlug = String(slug || '').trim().toLowerCase();
  if (!isValidInstanceSlug(normalizedSlug)) {
    const err = new Error('Invalid queue URL id. Use 3-32 lowercase letters, numbers, or hyphens.');
    err.status = 400;
    err.code = 'invalid_slug';
    throw err;
  }

  const taken = await queryOne('SELECT id FROM instances WHERE slug = $1', [normalizedSlug]);
  if (taken) {
    const err = new Error('That queue URL is already taken. Choose another.');
    err.status = 409;
    err.code = 'slug_taken';
    throw err;
  }

  const resolvedDisplayName =
    typeof displayName === 'string' && displayName.trim()
      ? displayName.trim().slice(0, 80)
      : normalizedSlug;

  const instance = await queryOne(
    `INSERT INTO instances (slug, owner_user_id, display_name)
     VALUES ($1, $2, $3) RETURNING *`,
    [normalizedSlug, user.id, resolvedDisplayName]
  );

  await seedDefaultInstanceConfig(instance.id);

  if (req) {
    logger.info('instance_created', {
      ...logger.requestFields(req),
      userId: user.id,
      instanceId: instance.id,
      slug: instance.slug
    });
  }

  return {
    instance: {
      id: instance.id,
      slug: instance.slug,
      display_name: instance.display_name
    },
    redirectUrl: `${getAccountOrigin()}/dashboard`
  };
}

async function listOwnedInstances(userId, { includeDisabled = false } = {}) {
  const result = await query(
    `SELECT id, slug, display_name, status, created_at,
            spotify_refresh_token_enc, spotify_user_id
     FROM instances
     WHERE owner_user_id = $1${includeDisabled ? '' : " AND status = 'active'"}
     ORDER BY created_at ASC`,
    [userId]
  );
  return result.rows.map(({ spotify_refresh_token_enc, spotify_user_id, ...row }) => ({
    ...row,
    spotify_connected: hasSpotifyConnection({ spotify_refresh_token_enc, spotify_user_id })
  }));
}

module.exports = { createOwnedInstance, listOwnedInstances };