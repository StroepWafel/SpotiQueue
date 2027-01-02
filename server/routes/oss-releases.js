const express = require('express');
const { requirePlatformSession, requireWritablePlatformSession } = require('../middleware/auth');
const { query, queryOne } = require('../db/pool');
const { fetchGithubReleases, releasesNewerThan, pickLatestRelease, resolveRepo, resolveRunningVersion } = require('../utils/githubReleases');
const { getRunningCommit, compareVersions } = require('../utils/ossVersion');
const { getOssUpdateSettings, applyOssUpdateSettings, startUpdate, startFakeUpdate, getWebhookSecret, verifyWebhookSignature,
  getUpdaterStatus, resolveUpdateTarget, detectInstall } = require('../utils/ossUpdate');
const { routeHandler, readString } = require('../utils/routeHandler');
const logger = require('../utils/logger');

const router = express.Router();

async function getAcknowledgedTag(userId) {
  const row = await queryOne('SELECT last_seen_release_notes_version FROM users WHERE id = $1', [userId]);
  return row?.last_seen_release_notes_version || '';
}

function setAcknowledgedTag(userId, tag) {
  return query('UPDATE users SET last_seen_release_notes_version = $1 WHERE id = $2', [tag, userId]);
}

router.get('/status', requirePlatformSession, routeHandler('oss_release_status_failed', 'Could not load releases', async (req, res) => {
  const refresh = req.query.refresh === '1';
  let releases = [];
  let checkError = null;
  try {
    releases = await fetchGithubReleases(30, { refresh });
  } catch (err) {
    logger.warn('github_releases_fetch_failed', logger.errorFields(err));
    checkError = 'Could not reach GitHub to check for releases.';
  }
  const latest = pickLatestRelease(releases);
  let acknowledgedTag = await getAcknowledgedTag(req.session.userId);
  const runningVersion = await resolveRunningVersion(releases);
  if (!acknowledgedTag && latest) {
    // A new install has already seen everything up to the version it runs.
    acknowledgedTag = releases.find((r) => compareVersions(r.tag, runningVersion) <= 0)?.tag || '';
    if (acknowledgedTag) await setAcknowledgedTag(req.session.userId, acknowledgedTag);
  }
  const unread = releasesNewerThan(releases, acknowledgedTag);
  const updateSettings = await getOssUpdateSettings();
  let target = null;
  try {
    target = await resolveUpdateTarget(updateSettings, { refresh, releases });
  } catch (err) {
    logger.warn('github_main_fetch_failed', logger.errorFields(err));
    checkError = checkError || 'Could not reach GitHub to check the main branch.';
  }

  res.json({
    repo: resolveRepo(),
    runningVersion,
    runningCommit: getRunningCommit().slice(0, 7) || null,
    acknowledgedTag,
    latestRelease: latest,
    releases,
    hasUnacknowledged: unread.length > 0,
    releasesSinceAcknowledged: unread,
    updateAvailable: !!target?.available,
    updateTarget: target,
    checkError,
    settings: updateSettings,
    updater: getUpdaterStatus(target)
  });
}));

router.get('/updater', requirePlatformSession, routeHandler('oss_updater_status_failed', 'Could not load update status', async (req, res) => {
  res.json(getUpdaterStatus());
}));

router.post('/acknowledge', requireWritablePlatformSession, routeHandler('oss_release_ack_failed', 'Could not mark releases as read', async (req, res) => {
  const tag = readString(req.body?.tag, 64).trim();
  if (!tag) return res.status(400).json({ error: 'tag is required' });
  await setAcknowledgedTag(req.session.userId, tag);
  res.json({ success: true, acknowledgedTag: tag });
}));

router.patch('/settings', requireWritablePlatformSession, routeHandler('oss_update_settings_save_failed', 'Could not save update settings', async (req, res) => {
  const body = req.body || {};
  const patch = {};
  if (body.fakeUpdateEnabled !== undefined) {
    return res.status(400).json({ error: 'The test update can only be turned on or off from the checkout.' });
  }
  for (const key of ['uiUpdateEnabled', 'autoUpdateEnabled', 'trackMainEnabled']) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'boolean') return res.status(400).json({ error: `${key} must be true or false` });
    patch[key] = body[key];
  }
  if (body.webhookSecret !== undefined) {
    if (typeof body.webhookSecret !== 'string' || body.webhookSecret.length > 512) {
      return res.status(400).json({ error: 'Webhook secret must be 512 characters or fewer' });
    }
    patch.webhookSecret = body.webhookSecret;
  }
  if ((patch.uiUpdateEnabled || patch.autoUpdateEnabled) && !detectInstall().supported) {
    return res.status(409).json({ error: 'This install cannot update itself.', code: 'update_unsupported' });
  }
  const changed = await applyOssUpdateSettings(patch);
  if (!changed.length) return res.status(400).json({ error: 'No settings to save' });
  res.json({ success: true, changed, settings: await getOssUpdateSettings() });
}));

router.post('/trigger-update', requireWritablePlatformSession, routeHandler('oss_update_trigger_failed', 'Could not start the update', async (req, res) => {
  const settings = await getOssUpdateSettings();
  if (!settings.uiUpdateEnabled) {
    return res.status(403).json({ error: 'Updates from the dashboard are turned off.' });
  }
  if (settings.fakeUpdateEnabled) {
    res.json({ success: true, ...(await startFakeUpdate('ui')) });
    return;
  }
  let target;
  try {
    target = await resolveUpdateTarget(settings, { refresh: true });
  } catch (err) {
    logger.warn('oss_update_target_failed', logger.errorFields(err));
    return res.status(502).json({ error: 'Could not reach GitHub to find the update.' });
  }
  if (!target) return res.status(409).json({ error: 'No release is published yet.' });
  if (!target.available) return res.status(409).json({ error: 'This install is already up to date.' });
  res.json({ success: true, ...(await startUpdate('ui', target.ref)) });
}));

async function handleGithubWebhook(req, res) {
  try {
    const secret = await getWebhookSecret();
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!verifyWebhookSignature(raw, req.headers['x-hub-signature-256'], secret)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }
    let payload;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
    const event = req.headers['x-github-event'];
    if (event === 'ping') return res.json({ ok: true, pong: true });
    if (event !== 'push') return res.json({ ok: true, ignored: true, reason: 'event' });
    const ref = payload?.ref || '';
    if (ref !== 'refs/heads/main') return res.json({ ok: true, ignored: true, ref });
    const settings = await getOssUpdateSettings();
    if (settings.fakeUpdateEnabled) return res.json({ ok: true, ignored: true, reason: 'fake_update' });
    if (!settings.trackMainEnabled) return res.json({ ok: true, ignored: true, reason: 'track_main_disabled' });
    if (!settings.autoUpdateEnabled) return res.json({ ok: true, ignored: true, reason: 'auto_update_disabled' });
    try {
      res.json({ ok: true, update: await startUpdate('webhook', 'main') });
    } catch (err) {
      if (err.code === 'update_running') return res.json({ ok: true, ignored: true, reason: 'update_running' });
      if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
      throw err;
    }
  } catch (err) {
    logger.error('oss_github_webhook_failed', { ...logger.requestFields(req), ...logger.errorFields(err) });
    if (!res.headersSent) res.status(500).json({ error: 'Webhook handling failed' });
  }
}

module.exports = router;
module.exports.handleGithubWebhook = handleGithubWebhook;
