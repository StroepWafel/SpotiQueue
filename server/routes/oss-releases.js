const express = require('express');
const { requirePlatformSession, requireWritablePlatformSession } = require('../middleware/auth');
const { getUserSetting, setUserSetting } = require('../utils/config');
const {
  fetchGithubReleases,
  releasesNewerThan,
  pickLatestRelease,
  resolveRepo
} = require('../utils/githubReleases');
const { getRunningVersion, compareVersions } = require('../utils/ossVersion');
const {
  getOssUpdateSettings,
  applyOssUpdateSettings,
  resolveUpdateScript,
  runUpdateScript,
  verifyWebhookSignature
} = require('../utils/ossUpdate');
const { getPlatformSetting } = require('../utils/config');
const logger = require('../utils/logger');

const router = express.Router();

const ACK_KEY = 'acknowledged_release_tag';

async function loadAcknowledgedTag(userId) {
  return (await getUserSetting(userId, ACK_KEY)) || '';
}

router.get('/status', requirePlatformSession, async (req, res) => {
  try {
    const releases = await fetchGithubReleases(15);
    const acknowledgedTag = await loadAcknowledgedTag(req.session.userId);
    const sinceAck = releasesNewerThan(releases, acknowledgedTag);
    const latest = pickLatestRelease(releases);
    const runningVersion = getRunningVersion();
    const updateSettings = await getOssUpdateSettings();
    const newerThanRunning = latest && compareVersions(latest.tag, runningVersion) > 0;

    res.json({
      repo: resolveRepo(),
      runningVersion,
      acknowledgedTag,
      latestRelease: latest,
      hasUnacknowledged: sinceAck.length > 0,
      releasesSinceAcknowledged: sinceAck,
      updateAvailable: newerThanRunning,
      updateScriptConfigured: !!resolveUpdateScript(),
      settings: updateSettings,
      manualUpdateDoc: '/oss-migration/UPDATING.md'
    });
  } catch (err) {
    logger.error('oss_release_status_error', { ...logger.errorFields(err) });
    res.status(500).json({ error: err.message || 'Release check failed' });
  }
});

router.post('/acknowledge', requireWritablePlatformSession, async (req, res) => {
  try {
    const tag = req.body?.tag;
    if (!tag || !String(tag).trim()) {
      return res.status(400).json({ error: 'tag required' });
    }
    await setUserSetting(req.session.userId, ACK_KEY, String(tag).trim());
    res.json({ success: true, acknowledgedTag: String(tag).trim() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/settings', requireWritablePlatformSession, async (req, res) => {
  try {
    const changed = await applyOssUpdateSettings(req.body || {});
    res.json({ success: true, changed, settings: await getOssUpdateSettings() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/trigger-update', requireWritablePlatformSession, async (req, res) => {
  try {
    const settings = await getOssUpdateSettings();
    if (!settings.uiUpdateEnabled && process.env.OSS_UI_UPDATE_ENABLED !== 'true') {
      return res.status(403).json({ error: 'UI update trigger is disabled. Enable it in account update settings or OSS_UI_UPDATE_ENABLED.' });
    }
    const result = await runUpdateScript('ui');
    res.json({ success: true, ...result });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

async function handleGithubWebhook(req, res) {
  try {
    const settings = await getOssUpdateSettings();
    if (!settings.trackMainEnabled) {
      return res.status(403).json({ error: 'Track main is disabled' });
    }
    const secret =
      (await getPlatformSetting('oss_update_webhook_secret')) ||
      process.env.OSS_UPDATE_WEBHOOK_SECRET ||
      '';
    const rawBody = req.body instanceof Buffer ? req.body : Buffer.from('');
    const sig = req.get('x-hub-signature-256');
    if (secret && !verifyWebhookSignature(rawBody, sig, secret)) {
      return res.status(401).json({ error: 'Invalid signature' });
    }
    const payload = JSON.parse(rawBody.toString('utf8') || '{}');
    const ref = payload.ref || '';
    if (ref !== 'refs/heads/main' && ref !== 'refs/heads/saas-to-oss-migration') {
      return res.json({ ignored: true, ref });
    }
    if (!settings.autoUpdateEnabled) {
      return res.json({ ignored: true, reason: 'auto_update_disabled' });
    }
    const result = await runUpdateScript('webhook');
    res.json({ success: true, ...result });
  } catch (err) {
    logger.error('oss_webhook_error', { ...logger.errorFields(err) });
    res.status(500).json({ error: err.message });
  }
}

module.exports = router;
module.exports.handleGithubWebhook = handleGithubWebhook;