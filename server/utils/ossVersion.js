const fs = require('fs');
const path = require('path');

function readPackageVersion() {
  try {
    const pkgPath = path.join(__dirname, '../../package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return String(pkg.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

function getRunningVersion() {
  const fromEnv = process.env.OSS_APP_VERSION;
  if (fromEnv && String(fromEnv).trim()) return String(fromEnv).trim();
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
  normalizeTag,
  compareVersions
};