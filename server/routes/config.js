const express = require('express');
const { getConfig, setConfig, getAllConfig } = require('../utils/config');
const { requireAdminSession } = require('../middleware/adminSession');
const { getInstanceAdminUrl, buildInstanceQueueUrl } = require('../utils/domains');
const { resolveQueueThemeVars, listQueueThemePresets } = require('../../shared/queueTheme.cjs');
const { getPublicDonationFields, DONATION_CONFIG_KEYS } = require('../../shared/donation.cjs');

const { validateVoteBumpConfigKey } = require('../utils/voteBumpLimits');
const { getVoteBumpSettings, buildVoteBumpPreview } = require('../utils/localQueue');

const router = express.Router({ mergeParams: true });

const { isSongListVisibleToGuests, isAnySongListVisibleToGuests } = require('../utils/songLists');
const { GUEST_AUTH_CONFIG_KEYS, validateGuestAuthModeValue } = require('../../shared/guestAuthModes.cjs');

function validateConfigValue(key, value) {
  const bump = validateVoteBumpConfigKey(key, value);
  if (bump && !bump.ok) return { error: bump.error, code: bump.code, feature: null };
  if (GUEST_AUTH_CONFIG_KEYS.includes(key)) {
    const mode = validateGuestAuthModeValue(value);
    if (!mode.ok) return { error: mode.error, code: 'invalid_guest_auth_mode', feature: null };
  }
  return null;
}

/** Validate a batch of config writes. The allowlist keeps display names required. */
async function prepareConfigUpdates(instanceId, updates) {
  const next = {};
  for (const [key, raw] of Object.entries(updates)) {
    const value = String(raw);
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

const SENSITIVE_KEYS = new Set(['admin_password', 'admin_password_hash', 'admin_totp_secret']);

function sanitizeConfigForClient(raw) {
  const config = { ...raw };
  for (const key of [...SENSITIVE_KEYS, ...DONATION_CONFIG_KEYS]) delete config[key];
  return config;
}

router.get('/public', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const slug = req.instanceSlug;
    const queueUrl = (await getConfig(instanceId, 'queue_url')) || buildInstanceQueueUrl(slug);
    res.json({
      instance_name: req.instance?.display_name || slug || '',
      prequeue_enabled: (await getConfig(instanceId, 'prequeue_enabled')) === 'true',
      search_ui_enabled: (await getConfig(instanceId, 'search_ui_enabled')) !== 'false',
      url_input_enabled: (await getConfig(instanceId, 'url_input_enabled')) !== 'false',
      voting_enabled: (await getConfig(instanceId, 'voting_enabled')) === 'true',
      voting_downvote_enabled: (await getConfig(instanceId, 'voting_downvote_enabled')) !== 'false',
      aura_enabled: (await getConfig(instanceId, 'aura_enabled')) === 'true',
      admin_panel_url: (await getConfig(instanceId, 'admin_panel_url')) || getInstanceAdminUrl(slug),
      rate_limit_redirect_to_admin: (await getConfig(instanceId, 'rate_limit_redirect_to_admin')) === 'true',
      rate_limit_custom_message_enabled: (await getConfig(instanceId, 'rate_limit_custom_message_enabled')) === 'true',
      rate_limit_custom_message: (await getConfig(instanceId, 'rate_limit_custom_message')) || '',
      queue_url: queueUrl,
      instance_slug: slug,
      queueing_enabled: (await getConfig(instanceId, 'queueing_enabled')) !== 'false',
      lyrics_delay_seconds: parseFloat((await getConfig(instanceId, 'lyrics_delay_seconds')) || '0') || 0,
      guest_whitelist_enabled: (await getConfig(instanceId, 'guest_whitelist_enabled')) === 'true',
      song_whitelist_enabled: (await getConfig(instanceId, 'song_whitelist_enabled')) === 'true',
      song_blacklist_enabled: (await getConfig(instanceId, 'song_blacklist_enabled')) !== 'false',
      guest_show_queue_length_estimate: (await getConfig(instanceId, 'guest_show_queue_length_estimate')) === 'true',
      guest_show_song_time_until: (await getConfig(instanceId, 'guest_show_song_time_until')) === 'true',
      bigscreen_show_queue_length_estimate: (await getConfig(instanceId, 'bigscreen_show_queue_length_estimate')) === 'true',
      bigscreen_show_song_time_until: (await getConfig(instanceId, 'bigscreen_show_song_time_until')) === 'true',
      song_lists_visible: await isAnySongListVisibleToGuests(instanceId),
      song_whitelist_visible: await isSongListVisibleToGuests(instanceId, 'allow'),
      song_blacklist_visible: await isSongListVisibleToGuests(instanceId, 'deny'),
      song_requests_enabled: (await getConfig(instanceId, 'song_requests_enabled')) === 'true',
      queue_theme_preset: (await getConfig(instanceId, 'queue_theme_preset')) || 'default',
      queue_theme_presets: listQueueThemePresets(),
      queue_theme_light: resolveQueueThemeVars(
        (await getConfig(instanceId, 'queue_theme_preset')) || 'default',
        'light'
      ).vars,
      queue_theme_dark: resolveQueueThemeVars(
        (await getConfig(instanceId, 'queue_theme_preset')) || 'default',
        'dark'
      ).vars,
      ...getPublicDonationFields()
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load config' });
  }
});

router.get('/', requireAdminSession, async (req, res) => {
  try {
    const raw = await getAllConfig(req.instanceId);
    const config = sanitizeConfigForClient(raw);
    const bump = await getVoteBumpSettings(req.instanceId);
    res.json({ config, vote_bump_preview: buildVoteBumpPreview(bump) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:key', requireAdminSession, async (req, res) => {
  try {
    const { key } = req.params;
    if (SENSITIVE_KEYS.has(key)) {
      return res.status(404).json({ error: 'Config key not found' });
    }
    const value = await getConfig(req.instanceId, key);
    if (value === null) {
      return res.status(404).json({ error: 'Config key not found' });
    }
    res.json({ key, value });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:key', requireAdminSession, async (req, res) => {
  try {
    const { key } = req.params;
    const { value } = req.body;
    if (value === undefined) {
      return res.status(400).json({ error: 'Value required' });
    }
    if (SENSITIVE_KEYS.has(key)) {
      return res.status(400).json({ error: 'Invalid config key' });
    }
    const prepared = await prepareConfigUpdates(req.instanceId, { [key]: value });
    if (prepared.error) return res.status(400).json(prepared.error);
    for (const [k, v] of Object.entries(prepared.updates)) await setConfig(req.instanceId, k, v);
    res.json({ success: true, key, value });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/', requireAdminSession, async (req, res) => {
  try {
    const updates = req.body;
    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ error: 'Config object required' });
    }
    const instanceId = req.instanceId;
    const prepared = await prepareConfigUpdates(instanceId, updates);
    if (prepared.error) return res.status(400).json(prepared.error);
    for (const [key, value] of Object.entries(prepared.updates)) {
      if (key === 'admin_password_configured') continue;
      if (SENSITIVE_KEYS.has(key)) continue;
      await setConfig(instanceId, key, String(value));
    }
    const raw = await getAllConfig(instanceId);
    const config = sanitizeConfigForClient(raw);
    res.json({ success: true, config });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;