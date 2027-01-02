const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getPlatformSetting, setPlatformSetting } = require('./config');
const logger = require('./logger');
const { encrypt, decrypt } = require('./encryption');
const { fetchGithubReleases, fetchMainCommit, pickLatestRelease, resolveRunningVersion } = require('./githubReleases');
const { getRunningCommit, compareVersions } = require('./ossVersion');

const ROOT = path.join(__dirname, '../..');
const DEPLOY_DIR = process.env.SPOTIQUEUE_DEPLOY_DIR || path.join(ROOT, '.deploy');
const ENC_PREFIX = 'enc:v1:';
const TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DOCKER_UPDATE_COMMAND = 'git pull && docker compose up -d --build';
const AUTO_UPDATE_INTERVAL_MS = 60 * 60 * 1000;

const FAKE_UPDATE_REF = 'test';
const FAKE_UPDATE_PHASE_MS = 1500;

const TOGGLE_KEYS = {
  uiUpdateEnabled: 'oss_ui_update_enabled',
  autoUpdateEnabled: 'oss_auto_update_enabled',
  trackMainEnabled: 'oss_track_main_enabled',
  fakeUpdateEnabled: 'oss_fake_update_enabled',
  webhookSecret: 'oss_update_webhook_secret'
};

const TOGGLES = {
  uiUpdateEnabled: { env: 'OSS_UI_UPDATE_ENABLED', fallback: true },
  autoUpdateEnabled: { env: 'OSS_AUTO_UPDATE_ENABLED', fallback: false },
  trackMainEnabled: { env: 'OSS_TRACK_MAIN_ENABLED', fallback: false }
};

function fail(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

/** A stored choice wins over the environment default. */
function resolveToggle(stored, envValue, fallback) {
  if (stored === 'true' || stored === 'false') return stored === 'true';
  if (envValue === 'true' || envValue === '1') return true;
  if (envValue === 'false' || envValue === '0') return false;
  return fallback;
}

async function getOssUpdateSettings() {
  const out = {};
  for (const [name, { env, fallback }] of Object.entries(TOGGLES)) {
    out[name] = resolveToggle(await getPlatformSetting(TOGGLE_KEYS[name]), process.env[env], fallback);
  }
  out.webhookSecretConfigured = !!(await getWebhookSecret());
  out.fakeUpdateEnabled = (await getPlatformSetting(TOGGLE_KEYS.fakeUpdateEnabled)) === 'true';
  return out;
}

/** Turn the hidden test update on or off. Only the checkout commands call this. */
async function setFakeUpdateEnabled(enabled) {
  await setPlatformSetting(TOGGLE_KEYS.fakeUpdateEnabled, enabled ? 'true' : 'false');
  return !!enabled;
}

async function applyOssUpdateSettings(patch) {
  const changed = [];
  for (const name of Object.keys(TOGGLES)) {
    if (patch[name] == null) continue;
    await setPlatformSetting(TOGGLE_KEYS[name], patch[name] ? 'true' : 'false');
    changed.push(name);
  }
  if (patch.webhookSecret != null) {
    const v = String(patch.webhookSecret).trim();
    if (v !== '********') {
      await setPlatformSetting(TOGGLE_KEYS.webhookSecret, v ? ENC_PREFIX + encrypt(v) : '');
      changed.push('webhookSecret');
    }
  }
  return changed;
}

/** Stored webhook secret, or the env fallback. Plaintext values from older installs still work. */
async function getWebhookSecret() {
  const stored = await getPlatformSetting(TOGGLE_KEYS.webhookSecret);
  if (stored && stored.startsWith(ENC_PREFIX)) {
    try {
      return decrypt(stored.slice(ENC_PREFIX.length));
    } catch (err) {
      logger.warn('oss_update_webhook_secret_unreadable', logger.errorFields(err));
    }
  } else if (stored) {
    return stored;
  }
  return process.env.OSS_UPDATE_WEBHOOK_SECRET || '';
}

function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;
  const sig = Buffer.from(String(signatureHeader));
  const expected = Buffer.from(`sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`);
  return sig.length === expected.length && crypto.timingSafeEqual(sig, expected);
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

function systemdUnit() {
  if (process.env.SPOTIQUEUE_SYSTEMD_UNIT) return process.env.SPOTIQUEUE_SYSTEMD_UNIT.replace(/\.service$/, '');
  const match = readText('/proc/self/cgroup').match(/\/([\w@.-]+)\.service$/m);
  return match ? match[1] : 'spotiqueue';
}

function unitFile(unit) {
  return ['/etc/systemd/system', '/lib/systemd/system', '/usr/lib/systemd/system', '/run/systemd/system']
    .map((dir) => path.join(dir, `${unit}.service`))
    .find((file) => fs.existsSync(file)) || '';
}

/** Whether a unit file runs from this checkout. */
function unitRunsCheckout(file, root = ROOT) {
  const text = file && readText(file);
  if (!text) return false;
  const roots = new Set([root]);
  try { roots.add(fs.realpathSync(root)); } catch { /* keep the given path */ }
  return [...roots].some((r) => text.includes(`${r}/`) || text.split('\n').some((line) => line.trim().replace(/\/$/, '').endsWith(`=${r}`)));
}

/** Commands that update a git checkout outside systemd. */
function manualUpdateCommand(ref) {
  const checkout = ref !== 'main' && TAG_RE.test(ref || '')
    ? `git checkout --detach refs/tags/${ref}`
    : 'git checkout main && git pull --ff-only origin main';
  return `git fetch origin --tags && ${checkout} && npm run install:all && npm run build`;
}

/** How this install can be updated. */
function detectInstall() {
  const custom = String(process.env.OSS_UPDATE_SCRIPT || '').trim();
  if (custom && !/(^|\/)scripts\/(oss-update|update-prod)\.sh$/.test(custom)) return { kind: 'custom', supported: true };
  if (process.env.SPOTIQUEUE_DOCKER === '1' || fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) {
    return { kind: 'docker', supported: false, command: DOCKER_UPDATE_COMMAND };
  }
  if (!fs.existsSync(path.join(ROOT, '.git'))) return { kind: 'manual', supported: false };
  const manual = { kind: 'git', supported: false, command: manualUpdateCommand('main') };
  if (!process.env.INVOCATION_ID || !fs.existsSync('/run/systemd/system')) return manual;
  const unit = systemdUnit();
  const updateUnit = unitFile(`${unit}-update`);
  if (updateUnit && (process.env.SPOTIQUEUE_SYSTEMD_UNIT || unitRunsCheckout(updateUnit))) return { kind: 'systemd', supported: true, unit };
  // Other services, such as PM2 started by systemd, also pass down INVOCATION_ID.
  if (updateUnit || !(process.env.SPOTIQUEUE_SYSTEMD_UNIT || unitRunsCheckout(unitFile(unit)))) return manual;
  const prefix = unit === 'spotiqueue' ? '' : `SPOTIQUEUE_SYSTEMD_UNIT=${unit} `;
  return { kind: 'systemd', supported: false, unit, command: `sudo ${prefix}bash scripts/deploy/install-systemd.sh` };
}

function readUpdateState() {
  try {
    return JSON.parse(readText(path.join(DEPLOY_DIR, 'update-state.json')));
  } catch {
    return null;
  }
}

function writeUpdateState(state) {
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  fs.writeFileSync(path.join(DEPLOY_DIR, 'update-state.json'), JSON.stringify(state));
}

function isUpdateRunning(state = readUpdateState()) {
  if (state?.status !== 'running') return false;
  return Date.now() - Date.parse(state.startedAt) < 60 * 60 * 1000;
}

function getUpdaterStatus(target) {
  const install = detectInstall();
  if (install.kind === 'git' && target?.ref) install.command = manualUpdateCommand(target.ref);
  const state = readUpdateState();
  return {
    ...install,
    running: isUpdateRunning(state),
    lastRun: state,
    autoUpdateIntervalMinutes: AUTO_UPDATE_INTERVAL_MS / 60000
  };
}

/** Pretend a newer version exists so the Updates page can be tested. */
function fakeUpdateTarget() {
  return { ref: FAKE_UPDATE_REF, kind: 'test', commit: null, known: true, available: true };
}

/** The ref an update would install, and whether it is newer than this install. */
async function resolveUpdateTarget(settings, { refresh = false, releases } = {}) {
  if (settings.fakeUpdateEnabled) return fakeUpdateTarget();
  if (settings.trackMainEnabled) {
    const sha = await fetchMainCommit({ refresh });
    const current = getRunningCommit();
    return { ref: 'main', kind: 'branch', commit: sha || null, known: !!current, available: !!sha && !!current && sha !== current };
  }
  const list = releases || await fetchGithubReleases(30, { refresh });
  const latest = pickLatestRelease(list);
  if (!latest) return null;
  return {
    ref: latest.tag,
    kind: 'tag',
    commit: null,
    known: true,
    available: compareVersions(latest.tag, await resolveRunningVersion(list)) > 0
  };
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 15000 }, (err, _stdout, stderr) => {
      if (err) {
        err.stderr = String(stderr || '').trim();
        reject(err);
      } else resolve();
    });
  });
}

function startCustomScript(script, trigger, ref) {
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  const log = fs.openSync(path.join(DEPLOY_DIR, 'update.log'), 'w');
  const startedAt = new Date().toISOString();
  const state = { status: 'running', trigger, ref, startedAt };
  writeUpdateState(state);
  const child = spawn(script, [], {
    cwd: ROOT,
    shell: true,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, OSS_UPDATE_TRIGGER: trigger, OSS_UPDATE_REF: ref }
  });
  fs.closeSync(log);
  const finish = (status) => writeUpdateState({ ...state, status, finishedAt: new Date().toISOString() });
  child.on('error', (err) => {
    logger.error('oss_update_script_failed', logger.errorFields(err));
    finish('failed');
  });
  child.on('exit', (code) => finish(code === 0 ? 'succeeded' : 'failed'));
  child.unref();
}

let starting = false;

function maintenanceFlagPath() {
  return path.join(ROOT, '.maintenance');
}

/** Drop a leftover test-update maintenance flag after a restart. */
function clearStaleFakeMaintenance() {
  try {
    if (fs.readFileSync(maintenanceFlagPath(), 'utf8').trim() === 'test update') {
      fs.rmSync(maintenanceFlagPath(), { force: true });
    }
  } catch {
    /* no leftover flag */
  }
}

async function defaultFakeUpdateRestart() {
  const install = detectInstall();
  if (install.kind === 'systemd' && install.supported && install.unit) {
    const args = ['restart', install.unit];
    try {
      if (process.getuid?.() === 0) await run('systemctl', args);
      else await run('sudo', ['-n', 'systemctl', ...args]);
      return;
    } catch (err) {
      logger.warn('oss_fake_update_systemctl_restart_failed', { ...logger.errorFields(err), stderr: err.stderr });
    }
  }
  process.kill(process.pid, 'SIGTERM');
}

let restartAfterFakeUpdate = defaultFakeUpdateRestart;

/** Tests replace the restart so the process stays up. */
function setFakeUpdateRestart(fn) {
  restartAfterFakeUpdate = typeof fn === 'function' ? fn : defaultFakeUpdateRestart;
}

function fakeUpdateDelayMs() {
  const n = parseInt(process.env.OSS_FAKE_UPDATE_DELAY_MS || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : FAKE_UPDATE_PHASE_MS;
}

function appendUpdateLog(line) {
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  fs.appendFileSync(path.join(DEPLOY_DIR, 'update.log'), `${line}\n`);
}

/**
 * Walk through progress, maintenance and a restart without checking out a tag,
 * switching branches, installing packages or changing the database.
 */
async function startFakeUpdate(trigger) {
  if (starting || isUpdateRunning()) throw fail(409, 'An update is already running.', 'update_running');
  starting = true;
  try {
    fs.mkdirSync(DEPLOY_DIR, { recursive: true });
    fs.writeFileSync(path.join(DEPLOY_DIR, 'update.log'), '');
    const startedAt = new Date().toISOString();
    const state = { status: 'running', trigger, ref: FAKE_UPDATE_REF, startedAt, fake: true };
    writeUpdateState(state);
    appendUpdateLog('==> test update');
    appendUpdateLog('This is a test update. The checkout, branch and database stay as they are.');
    const delay = fakeUpdateDelayMs();
    setTimeout(() => {
      appendUpdateLog('==> enable maintenance');
      try {
        fs.writeFileSync(maintenanceFlagPath(), 'test update\n');
      } catch (err) {
        logger.warn('oss_fake_update_maintenance_failed', logger.errorFields(err));
      }
      setTimeout(() => {
        try {
          fs.rmSync(maintenanceFlagPath(), { force: true });
        } catch (err) {
          logger.warn('oss_fake_update_maintenance_clear_failed', logger.errorFields(err));
        }
        appendUpdateLog('==> restart');
        writeUpdateState({ ...state, status: 'succeeded', finishedAt: new Date().toISOString() });
        try {
          restartAfterFakeUpdate();
        } catch (err) {
          logger.error('oss_fake_update_restart_failed', logger.errorFields(err));
        }
      }, delay).unref?.();
    }, delay).unref?.();
    logger.info('oss_fake_update_started', { trigger });
    return { started: true, ref: FAKE_UPDATE_REF, fake: true };
  } finally {
    starting = false;
  }
}

/** Start installing `ref`, a release tag or `main`. */
async function startUpdate(trigger, ref) {
  const install = detectInstall();
  if (!install.supported) {
    throw fail(409, install.kind === 'docker'
      ? 'Docker installs are updated with Docker Compose.'
      : 'Automatic updates need a git checkout run by systemd.', 'update_unsupported');
  }
  if (!TAG_RE.test(ref || '')) throw fail(400, 'Invalid update target');
  if (ref === FAKE_UPDATE_REF) throw fail(400, 'Invalid update target');
  if (starting || isUpdateRunning()) throw fail(409, 'An update is already running.', 'update_running');
  starting = true;
  try {
    if (install.kind === 'custom') {
      startCustomScript(process.env.OSS_UPDATE_SCRIPT, trigger, ref);
    } else {
      fs.mkdirSync(DEPLOY_DIR, { recursive: true });
      fs.writeFileSync(path.join(DEPLOY_DIR, 'update-request'), `${ref}\n${trigger}\n`);
      const startedAt = new Date().toISOString();
      writeUpdateState({ status: 'running', trigger, ref, startedAt });
      const args = ['start', '--no-block', `${install.unit}-update.service`];
      try {
        if (process.getuid?.() === 0) await run('systemctl', args);
        else await run('sudo', ['-n', 'systemctl', ...args]);
      } catch (err) {
        logger.error('oss_update_start_failed', { ...logger.errorFields(err), stderr: err.stderr });
        fs.rmSync(path.join(DEPLOY_DIR, 'update-request'), { force: true });
        writeUpdateState({ status: 'failed', trigger, ref, startedAt, finishedAt: new Date().toISOString(), message: 'Could not start the update service.' });
        throw fail(409, 'Could not start the update service. Run scripts/deploy/install-systemd.sh again.', 'update_start_failed');
      }
    }
    logger.info('oss_update_started', { trigger, ref });
    return { started: true, ref };
  } finally {
    starting = false;
  }
}

/** Install a newer release or main commit when auto-update is on. */
async function checkForAutoUpdate() {
  const settings = await getOssUpdateSettings();
  if (!settings.autoUpdateEnabled || settings.fakeUpdateEnabled || !detectInstall().supported || isUpdateRunning()) return false;
  const target = await resolveUpdateTarget({ ...settings, fakeUpdateEnabled: false }, { refresh: true });
  if (!target?.available) return false;
  const last = readUpdateState();
  const attempt = target.commit || target.ref;
  if (last?.status === 'failed' && (await getPlatformSetting('oss_auto_update_attempt')) === attempt) return false;
  await setPlatformSetting('oss_auto_update_attempt', attempt);
  await startUpdate('auto', target.ref);
  return true;
}

function startAutoUpdateCheck() {
  const tick = () => checkForAutoUpdate().catch((err) => logger.warn('oss_auto_update_failed', logger.errorFields(err)));
  const first = setTimeout(tick, 60 * 1000);
  const timer = setInterval(tick, AUTO_UPDATE_INTERVAL_MS);
  first.unref?.();
  timer.unref?.();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

module.exports = {
  getOssUpdateSettings,
  setFakeUpdateEnabled,
  applyOssUpdateSettings,
  getWebhookSecret,
  verifyWebhookSignature,
  detectInstall,
  manualUpdateCommand,
  unitRunsCheckout,
  getUpdaterStatus,
  resolveUpdateTarget,
  fakeUpdateTarget,
  resolveToggle,
  startUpdate,
  startFakeUpdate,
  setFakeUpdateRestart,
  clearStaleFakeMaintenance,
  checkForAutoUpdate,
  startAutoUpdateCheck,
  FAKE_UPDATE_REF,
  TOGGLE_KEYS
};
