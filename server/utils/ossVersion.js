const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');

function readFile(file) {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

function readPackageVersion() {
  try {
    return String(JSON.parse(readFile(path.join(ROOT, 'package.json'))).version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

const SHA_RE = /^[0-9a-f]{40}$/;
const RELEASE_TAG_RE = /^v?\d+(\.\d+)*$/;

/** The git directory of a checkout or worktree, or '' when there is none. */
function gitDir(root) {
  const dotGit = path.join(root, '.git');
  try {
    if (fs.statSync(dotGit).isDirectory()) return dotGit;
  } catch {
    return '';
  }
  const link = readFile(dotGit).match(/^gitdir: (.+)$/m);
  return link ? path.resolve(root, link[1].trim()) : '';
}

/** The commit this install runs, read from the checkout or recorded in the Docker image. */
function getRunningCommit(root = ROOT) {
  const dir = gitDir(root);
  if (!dir) {
    const built = readFile(path.join(root, '.build-commit'));
    return SHA_RE.test(built) ? built : '';
  }
  const head = readFile(path.join(dir, 'HEAD'));
  const ref = head.startsWith('ref: ') ? head.slice(5) : '';
  if (!ref) return SHA_RE.test(head) ? head : '';
  const common = path.resolve(dir, readFile(path.join(dir, 'commondir')) || '.');
  const loose = readFile(path.join(dir, ref)) || readFile(path.join(common, ref));
  if (loose) return loose;
  const packed = readFile(path.join(common, 'packed-refs')).split('\n').find((line) => line.endsWith(` ${ref}`));
  return packed ? packed.split(' ')[0] : '';
}

const tagCache = new Map();

/** The newest release tag contained in the checked-out commit. */
function getCheckoutRelease(root = ROOT) {
  const commit = gitDir(root) && getRunningCommit(root);
  if (!commit) return '';
  const key = `${root}:${commit}`;
  const hit = tagCache.get(key);
  if (hit && Date.now() - hit.at < 60 * 1000) return hit.release;
  let release = '';
  try {
    const out = execFileSync('git', ['-c', `safe.directory=${root}`, '-C', root, 'tag', '--merged', commit], {
      encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore']
    });
    release = out.split('\n').filter((t) => RELEASE_TAG_RE.test(t)).sort(compareVersions).pop() || '';
  } catch {
    release = '';
  }
  tagCache.set(key, { release, at: Date.now() });
  return release;
}

/** The version set by the environment or recorded by the updater, or ''. */
function getRecordedVersion() {
  const fromEnv = String(process.env.OSS_APP_VERSION || '').trim();
  if (fromEnv) return fromEnv;
  const installed = readFile(path.join(ROOT, '.deploy/release'));
  const commit = getRunningCommit();
  if (installed && commit && readFile(path.join(ROOT, '.deploy/commit')) === commit) return normalizeTag(installed);
  return '';
}

function getRunningVersion() {
  return getRecordedVersion() || normalizeTag(getCheckoutRelease()) || readPackageVersion();
}

function normalizeTag(tag) {
  if (!tag) return '';
  return String(tag).trim().replace(/^v/i, '');
}

/** Loose semver compare: returns 1 if a>b, -1 if a<b, 0 if equal */
function compareVersions(a, b) {
  const pa = normalizeTag(a).split(/[.-]/).filter(Boolean);
  const pb = normalizeTag(b).split(/[.-]/).filter(Boolean);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const na = parseInt(pa[i], 10);
    const nb = parseInt(pb[i], 10);
    const aNum = Number.isFinite(na) ? na : pa[i] || '';
    const bNum = Number.isFinite(nb) ? nb : pb[i] || '';
    if (aNum > bNum) return 1;
    if (aNum < bNum) return -1;
  }
  return 0;
}

module.exports = {
  getRunningVersion,
  getRecordedVersion,
  getCheckoutRelease,
  readPackageVersion,
  getRunningCommit,
  normalizeTag,
  compareVersions
};
