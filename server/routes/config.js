const express = require('express');
const { getConfig, setConfig, getAllConfig } = require('../utils/config');
const { requireAdminSession } = require('../middleware/adminSession');
const { setAdminPasswordFromPlain, sanitizeConfigForClient } = require('../utils/adminPassword');
const { getInstanceAdminUrl, buildInstanceQueueUrl } = require('../utils/domains');
const { resolveQueueThemeVars, listQueueThemePresets } = require('../../shared/queueTheme.cjs');

const router = express.Router({ mergeParams: true });

const SENSITIVE_KEYS = new Set(['admin_password', 'admin_password_hash']);

router.get('/public', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const slug = req.instanceSlug;
    const queueUrl = (await getConfig(instanceId, 'queue_url')) || buildInstanceQueueUrl(slug);
    res.json({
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
      queue_grace_period_enabled: (await getConfig(instanceId, 'queue_grace_period_enabled')) !== 'false',
      queue_grace_period_seconds: parseInt((await getConfig(instanceId, 'queue_grace_period_seconds')) || '5', 10),
      song_lists_visible: (await getConfig(instanceId, 'song_lists_visible')) === 'true',
      song_whitelist_visible: (await getConfig(instanceId, 'song_whitelist_visible')) === 'true',
      song_blacklist_visible: (await getConfig(instanceId, 'song_blacklist_visible')) === 'true',
      song_requests_enabled: (await getConfig(instanceId, 'song_requests_enabled')) === 'true',
      guest_local_auth_enabled: (await getConfig(instanceId, 'guest_local_auth_enabled')) === 'true',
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
      donation_url:
        (await getConfig(instanceId, 'donation_url')) ||
        process.env.DONATION_URL ||
        '',
      donation_banner_enabled: (await getConfig(instanceId, 'donation_banner_enabled')) === 'true',
      donation_footer_enabled: (await getConfig(instanceId, 'donation_footer_enabled')) === 'true'
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load config' });
  }
});

router.get('/', requireAdminSession, async (req, res) => {
  try {
    const raw = await getAllConfig(req.instanceId);
    const config = await sanitizeConfigForClient(req.instanceId, raw);
    res.json({ config });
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
    if (key === 'admin_password') {
      if (!String(value).trim()) {
        return res.status(400).json({ error: 'Password cannot be empty' });
      }
      await setAdminPasswordFromPlain(req.instanceId, String(value));
      return res.json({ success: true, key, value: '[redacted]' });
    }
    if (SENSITIVE_KEYS.has(key)) {
      return res.status(400).json({ error: 'Invalid config key' });
    }
    await setConfig(req.instanceId, key, String(value));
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
    for (const [key, value] of Object.entries(updates)) {
      if (key === 'admin_password_configured') continue;
      if (key === 'admin_password') {
        if (String(value).trim()) {
          await setAdminPasswordFromPlain(instanceId, String(value));
        }
        continue;
      }
      if (SENSITIVE_KEYS.has(key)) continue;
      await setConfig(instanceId, key, String(value));
    }
    const raw = await getAllConfig(instanceId);
    const config = await sanitizeConfigForClient(instanceId, raw);
    res.json({ success: true, config });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;