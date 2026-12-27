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

/** The checked-out git commit, or '' outside a git checkout. */
function getRunningCommit(root = ROOT) {
  const head = readFile(path.join(root, '.git/HEAD'));
  if (!head) return '';
  const ref = head.startsWith('ref: ') ? head.slice(5) : '';
  if (!ref) return /^[0-9a-f]{40}$/.test(head) ? head : '';
  const loose = readFile(path.join(root, '.git', ref));
  if (loose) return loose;
  const packed = readFile(path.join(root, '.git/packed-refs')).split('\n').find((line) => line.endsWith(` ${ref}`));
  return packed ? packed.split(' ')[0] : '';
}

function getRunningVersion() {
  const fromEnv = process.env.OSS_APP_VERSION;
  if (fromEnv && String(fromEnv).trim()) return String(fromEnv).trim();
  const installed = readFile(path.join(ROOT, '.deploy/release'));
  const commit = getRunningCommit();
  if (installed && commit && readFile(path.join(ROOT, '.deploy/commit')) === commit) return normalizeTag(installed);
  return readPackageVersion();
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
  getRunningCommit,
  normalizeTag,
  compareVersions
};
