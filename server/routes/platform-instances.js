const express = require('express');
const { query, queryOne } = require('../db/pool');
const { requirePlatformSession, readOnlyAccountPayload } = require('../middleware/auth');
const { clearTokenCache, clearPlayerCaches } = require('../utils/spotify');
const { resolveSpotifyDisplayName } = require('../utils/spotifyProfile');
const { getSpotifyAccountRedirectUri, isValidInstanceSlug, buildInstanceQueueUrl } = require('../utils/domains');
const { deleteInstanceById } = require('../utils/userAdmin');
const { createOwnedInstance, listOwnedInstances } = require('../utils/createInstance');
const { userHasSpotifyAppReady } = require('../utils/spotifyAppCredentials');
const { startInstanceSpotifyAuthorize } = require('../utils/spotifyOwnerOAuth');
const { isSpotifyByoRequired } = require('../utils/platformSettings');
const { resolveSpotifyAppCredentials } = require('../utils/spotifyAppCredentials');
const { getUserSetting, setUserSetting, setPlatformSetting } = require('../utils/config');
const logger = require('../utils/logger');
const { routeHandler } = require('../utils/routeHandler');

const router = express.Router({ mergeParams: true });
const DISPLAY_NAME_MAX = 80;
const { DEFAULT_INSTANCE_ID_KEY } = require('../utils/defaultQueueRedirectLogic');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(requirePlatformSession);

async function loadOwnedInstance(req, res) {
  const slug = String(req.params.slug || '').toLowerCase();
  if (!isValidInstanceSlug(slug)) {
    res.status(400).json({ error: 'Invalid instance slug' });
    return null;
  }
  const instance = await queryOne('SELECT * FROM instances WHERE slug = $1 AND status = $2', [slug, 'active']);
  if (!instance) {
    res.status(404).json({ error: 'Instance not found' });
    return null;
  }
  if (instance.owner_user_id !== req.session.userId) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }
  return instance;
}

router.get('/', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const instances = await listOwnedInstances(req.session.userId, { includeDisabled: !!req.user?.banned_at });
  res.json({ instances });
}));

router.get('/preferences/default-queue', routeHandler('default_queue_load_failed', 'Could not load the default queue', async (req, res) => {
  const raw = await getUserSetting(req.session.userId, DEFAULT_INSTANCE_ID_KEY);
  res.json({ defaultInstanceId: raw || null });
}));

router.use((req, res, next) => {
  if (req.user?.banned_at) return res.status(403).json(readOnlyAccountPayload());
  next();
});

router.put('/preferences/default-queue', routeHandler('default_queue_save_failed', 'Could not save the default queue', async (req, res) => {
  const { instanceId } = req.body || {};
  let id = '';
  if (instanceId != null && instanceId !== '') {
    if (typeof instanceId !== 'string' || !UUID_RE.test(instanceId)) {
      return res.status(400).json({ error: 'Choose one of your active queues' });
    }
    const owned = await queryOne(
      `SELECT id FROM instances WHERE id = $1 AND owner_user_id = $2 AND status = 'active'`,
      [instanceId, req.session.userId]
    );
    if (!owned) return res.status(400).json({ error: 'Choose one of your active queues' });
    id = owned.id;
  }
  await setUserSetting(req.session.userId, DEFAULT_INSTANCE_ID_KEY, id);
  await setPlatformSetting(DEFAULT_INSTANCE_ID_KEY, id);
  res.json({ success: true, defaultInstanceId: id || null });
}));

router.post('/', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const { displayName, slug } = req.body || {};
  if (typeof slug !== 'string') return res.status(400).json({ error: 'Queue URL id is required', code: 'invalid_slug' });
  if (displayName != null && typeof displayName !== 'string') return res.status(400).json({ error: 'Display name must be text' });
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const result = await createOwnedInstance({ user, slug, displayName, req });
    res.status(201).json({ success: true, instance: result.instance, redirectUrl: result.redirectUrl });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
}));

router.patch('/:slug', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const instance = await loadOwnedInstance(req, res);
  if (!instance) return;
  const raw = req.body?.displayName ?? req.body?.display_name;
  const rawSlug = req.body?.slug;
  if (raw === undefined && rawSlug === undefined) return res.status(400).json({ error: 'Display name is required' });

  let displayName = instance.display_name;
  if (raw !== undefined) {
    if (typeof raw !== 'string') return res.status(400).json({ error: 'Display name is required' });
    displayName = raw.trim().slice(0, DISPLAY_NAME_MAX);
    if (!displayName) return res.status(400).json({ error: 'Display name cannot be empty' });
  }
  let slug = instance.slug;
  if (rawSlug !== undefined) {
    slug = typeof rawSlug === 'string' ? rawSlug.trim().toLowerCase() : '';
    if (!isValidInstanceSlug(slug)) {
      return res.status(400).json({
        error: 'Invalid queue URL id. Use 3-32 lowercase letters, numbers, or hyphens.',
        code: 'invalid_slug'
      });
    }
  }

  try {
    await query('UPDATE instances SET display_name = $2, slug = $3, updated_at = NOW() WHERE id = $1', [instance.id, displayName, slug]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That queue URL is already taken. Choose another.', code: 'slug_taken' });
    }
    throw err;
  }
  if (slug !== instance.slug) {
    // A saved copy of the old default URL would now point at a missing page.
    await query(
      `UPDATE instance_config SET value = '', updated_at = NOW()
       WHERE instance_id = $1 AND key = 'queue_url' AND value = ANY($2::text[])`,
      [instance.id, [buildInstanceQueueUrl(instance.slug), `/${instance.slug}`]]
    );
    logger.info('instance_slug_changed', { ...logger.requestFields(req), instanceId: instance.id, from: instance.slug, to: slug });
  }
  instance.display_name = displayName;
  instance.slug = slug;
  res.json({ success: true, instance: { slug: instance.slug, display_name: instance.display_name } });
}));

router.delete('/:slug', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const instance = await loadOwnedInstance(req, res);
  if (!instance) return;
  const confirmSlug = String(req.body?.confirmSlug || '').toLowerCase().trim();
  if (confirmSlug !== instance.slug) {
    return res.status(400).json({ error: 'Type the instance slug to confirm deletion' });
  }
  await deleteInstanceById(instance.id);
  logger.info('instance_deleted', { ...logger.requestFields(req), instanceId: instance.id });
  res.json({ success: true, slug: instance.slug });
}));

router.get('/:slug/spotify/status', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const instance = await loadOwnedInstance(req, res);
  if (!instance) return;
  const profile = await resolveSpotifyDisplayName(instance);
  const requireByo = await isSpotifyByoRequired();
  const owner = await queryOne('SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1', [instance.owner_user_id]);
  const app = await resolveSpotifyAppCredentials(instance);
  res.json({
    slug: instance.slug,
    display_name: instance.display_name,
    connected: !!(instance.spotify_refresh_token_enc && profile.spotify_user_id),
    spotify_user_id: profile.spotify_user_id,
    spotify_display_name: profile.spotify_display_name,
    has_client_credentials: requireByo
      ? !!(owner?.spotify_client_id && owner?.spotify_client_secret_enc)
      : !!(app.clientId && app.clientSecret),
    requireByo,
    redirectUri: await getSpotifyAccountRedirectUri()
  });
}));

const { credentialsMoved } = require('./auth');
router.put('/:slug/spotify/credentials', credentialsMoved);
router.delete('/:slug/spotify/credentials', credentialsMoved);

router.get('/:slug/spotify/authorize', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const instance = await loadOwnedInstance(req, res);
  if (!instance) return;
  const owner = await queryOne('SELECT * FROM users WHERE id = $1', [instance.owner_user_id]);
  if (!(await userHasSpotifyAppReady(owner))) {
    return res.status(400).json({ error: 'Add Spotify credentials in Account first', code: 'byok_missing' });
  }
  res.json(await startInstanceSpotifyAuthorize(instance, req, { res }));
}));

router.post('/:slug/spotify/disconnect', routeHandler('instance_route_failed', 'Could not update this queue', async (req, res) => {
  const instance = await loadOwnedInstance(req, res);
  if (!instance) return;
  await query(
    `UPDATE instances SET spotify_refresh_token_enc = NULL, spotify_user_id = NULL, spotify_display_name = NULL, updated_at = NOW() WHERE id = $1`,
    [instance.id]
  );
  clearTokenCache(instance.id);
  clearPlayerCaches(instance.id);
  logger.info('instance_spotify_disconnected', { ...logger.requestFields(req), instanceId: instance.id, via: 'platform' });
  res.json({ success: true });
}));

module.exports = router;