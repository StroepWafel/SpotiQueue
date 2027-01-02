const express = require('express');
const crypto = require('crypto');
const { getConfig, setConfig, getAllConfig } = require('../utils/config');
const { requireAdminSession } = require('../middleware/adminSession');
const { getInstanceAdminUrl, buildInstanceQueueUrl } = require('../utils/domains');
const { getPublicDonationFields } = require('../../shared/donation.cjs');
const { getVoteBumpSettings, buildVoteBumpPreview } = require('../utils/localQueue');
const { parseCustomThemes, resolveActiveThemeColors } = require('../utils/queueTheme');
const { ALLOWED_INSTANCE_CONFIG_KEYS, validateConfigValue } = require('../utils/configValidation');
const { routeHandler } = require('../utils/routeHandler');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

/** Validate a batch of config writes. The allowlist keeps display names required. */
async function prepareConfigUpdates(instanceId, updates) {
  const next = {};
  for (const [key, raw] of Object.entries(updates)) {
    if (raw !== null && typeof raw === 'object') {
      return { error: { error: 'Config values must be strings.', code: 'invalid_config_value' } };
    }
    const value = raw === null ? '' : String(raw);
    const invalid = validateConfigValue(key, value);
    if (invalid) return { error: invalid };
    next[key] = value;
  }
  if (next.guest_whitelist_enabled === 'true') next.require_username = 'true';
  if (next.require_username === 'false' && next.guest_whitelist_enabled === undefined) {
    if ((await getConfig(instanceId, 'guest_whitelist_enabled')) === 'true') {
      return {
        error: {
          error: 'Require username cannot be turned off while guest allowlist is on.',
          code: 'guest_allowlist_requires_username'
        }
      };
    }
  }
  return { updates: next };
}

function sanitizeConfigForClient(raw) {
  return Object.fromEntries(Object.entries(raw).filter(([key]) => ALLOWED_INSTANCE_CONFIG_KEYS.has(key)));
}

function sendShortCachedJson(req, res, body) {
  const payload = JSON.stringify(body);
  const etag = `"${crypto.createHash('sha1').update(payload).digest('hex')}"`;
  res.set('Cache-Control', 'private, max-age=2');
  res.set('ETag', etag);
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  res.type('json').send(payload);
}

router.get('/public', routeHandler('public_config_failed', 'Failed to load config', async (req, res) => {
  const slug = req.instanceSlug;
  const config = await getAllConfig(req.instanceId);

  const lyricsDelayRaw = parseFloat(config.lyrics_delay_seconds || '0');
  let lyricsDelaySeconds = 0;
  if (Number.isFinite(lyricsDelayRaw)) {
    const ticks = Math.max(-12, Math.min(12, Math.round(lyricsDelayRaw / 0.2)));
    lyricsDelaySeconds = Number((ticks * 0.2).toFixed(1));
  }

  const legacyVisible = config.song_lists_visible !== 'false';
  const whitelistVisible = config.song_whitelist_visible != null ? config.song_whitelist_visible !== 'false' : legacyVisible;
  const blacklistVisible = config.song_blacklist_visible != null ? config.song_blacklist_visible !== 'false' : legacyVisible;
  const themeEnabled = config.theme_enabled === 'true';

  sendShortCachedJson(req, res, {
    prequeue_enabled: config.prequeue_enabled === 'true',
    search_ui_enabled: config.search_ui_enabled !== 'false',
    url_input_enabled: config.url_input_enabled !== 'false',
    voting_enabled: config.voting_enabled === 'true',
    voting_downvote_enabled: config.voting_downvote_enabled !== 'false',
    aura_enabled: config.aura_enabled === 'true',
    lyrics_delay_seconds: lyricsDelaySeconds,
    admin_panel_url: getInstanceAdminUrl(slug),
    rate_limit_redirect_to_admin: config.rate_limit_redirect_to_admin === 'true',
    rate_limit_custom_message_enabled: config.rate_limit_custom_message_enabled === 'true',
    rate_limit_custom_message: config.rate_limit_custom_message || '',
    queue_url: config.queue_url || buildInstanceQueueUrl(slug),
    queueing_enabled: config.queueing_enabled !== 'false',
    guest_whitelist_enabled: config.guest_whitelist_enabled === 'true',
    song_whitelist_enabled: config.song_whitelist_enabled === 'true',
    song_blacklist_enabled: config.song_blacklist_enabled !== 'false',
    song_whitelist_visible: whitelistVisible,
    song_blacklist_visible: blacklistVisible,
    song_lists_visible: whitelistVisible || blacklistVisible,
    song_requests_enabled: config.song_requests_enabled === 'true',
    instance_slug: slug,
    instance_name: req.instance?.display_name || slug || '',
    theme: {
      enabled: themeEnabled,
      colors: themeEnabled ? resolveActiveThemeColors(config.active_theme, parseCustomThemes(config.custom_themes)) : null
    },
    guest_show_queue_length_estimate: config.guest_show_queue_length_estimate === 'true',
    guest_show_song_time_until: config.guest_show_song_time_until === 'true',
    bigscreen_show_queue_length_estimate: config.bigscreen_show_queue_length_estimate === 'true',
    bigscreen_show_song_time_until: config.bigscreen_show_song_time_until === 'true',
    ...getPublicDonationFields()
  });
}));

router.get('/', requireAdminSession, routeHandler('instance_config_load_failed', 'Failed to load config', async (req, res) => {
  const config = sanitizeConfigForClient(await getAllConfig(req.instanceId));
  const bump = await getVoteBumpSettings(req.instanceId);
  res.json({ config, vote_bump_preview: buildVoteBumpPreview(bump) });
}));

router.get('/:key', requireAdminSession, routeHandler('instance_config_load_failed', 'Failed to load config', async (req, res) => {
  const { key } = req.params;
  const value = ALLOWED_INSTANCE_CONFIG_KEYS.has(key) ? await getConfig(req.instanceId, key) : null;
  if (value === null) return res.status(404).json({ error: 'Config key not found' });
  res.json({ key, value });
}));

router.put('/:key', requireAdminSession, routeHandler('instance_config_save_failed', 'Failed to save config', async (req, res) => {
  const { key } = req.params;
  const value = req.body?.value;
  if (value === undefined) return res.status(400).json({ error: 'Value required' });
  const prepared = await prepareConfigUpdates(req.instanceId, { [key]: value });
  if (prepared.error) return res.status(400).json(prepared.error);
  for (const [k, v] of Object.entries(prepared.updates)) await setConfig(req.instanceId, k, v);
  logger.info('instance_config_updated', { ...logger.requestFields(req), key });
  res.json({ success: true, key, value: prepared.updates[key] });
}));

router.put('/', requireAdminSession, routeHandler('instance_config_save_failed', 'Failed to save config', async (req, res) => {
  const updates = req.body;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return res.status(400).json({ error: 'Config object required' });
  }
  const prepared = await prepareConfigUpdates(req.instanceId, updates);
  if (prepared.error) return res.status(400).json(prepared.error);
  for (const [key, value] of Object.entries(prepared.updates)) await setConfig(req.instanceId, key, value);
  logger.info('instance_config_bulk_updated', { ...logger.requestFields(req), keys: Object.keys(prepared.updates) });
  res.json({ success: true, config: sanitizeConfigForClient(await getAllConfig(req.instanceId)) });
}));

module.exports = router;
