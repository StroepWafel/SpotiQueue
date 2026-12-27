/**
 * Phase 3 checkpoint helpers (no live server required).
 * Usage: OSS_RELEASE_MOCK_JSON='[...]' node scripts/smoke/phase3-checkpoints.mjs
 */
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { compareVersions, normalizeTag } = require('../../server/utils/ossVersion.js');
const { releasesNewerThan } = require('../../server/utils/githubReleases.js');

const mock = process.env.OSS_RELEASE_MOCK_JSON;
if (!mock) {
  console.log('Set OSS_RELEASE_MOCK_JSON to exercise release UI in dev (see oss-migration/UPDATING.md).');
} else {
  const releases = JSON.parse(mock).map((r) => ({
    tag: r.tag_name || r.tag,
    name: r.name || r.tag_name
  }));
  const newer = releasesNewerThan(releases, 'v1.0.0');
  console.log('Releases newer than v1.0.0:', newer.map((r) => r.tag).join(', ') || '(none)');
}

console.log('normalizeTag v2.0.0 =>', normalizeTag('v2.0.0'));
console.log('compare 2.0.0 vs 1.0.0 =>', compareVersions('2.0.0', '1.0.0'));