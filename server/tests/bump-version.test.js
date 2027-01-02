const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '../..');
const FILES = [
  'package.json',
  'package-lock.json',
  'client/package.json',
  'client/package-lock.json',
  'admin/package.json',
  'admin/package-lock.json'
];

async function loadBump() {
  return import(pathToFileURL(path.join(ROOT, 'scripts/bump-version.mjs')).href);
}

function copyVersionFiles(dest) {
  for (const rel of FILES) {
    const target = path.join(dest, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), target);
  }
}

describe('release version bump', () => {
  it('bumps major, minor, and patch from the program version', async () => {
    const { nextVersion, releaseTag } = await loadBump();
    assert.equal(nextVersion('1.0.0', 'patch'), '1.0.1');
    assert.equal(nextVersion('1.0.9', 'minor'), '1.1.0');
    assert.equal(nextVersion('1.4.2', 'major'), '2.0.0');
    assert.equal(releaseTag('1.0.1'), 'v1.0.1');
    assert.throws(() => nextVersion('1.0', 'patch'), /major\.minor\.patch/);
    assert.throws(() => nextVersion('1.0.0', 'build'), /major, minor, or patch/);
  });

  it('keeps package files and the release tag on the same version', async () => {
    const { bumpVersionFiles } = await loadBump();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-bump-'));
    try {
      copyVersionFiles(dir);
      const before = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
      const result = bumpVersionFiles(dir, 'patch');
      assert.equal(result.current, before);
      assert.equal(result.tag, `v${result.next}`);
      for (const rel of FILES) {
        const data = JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
        assert.equal(data.version, result.next, rel);
        if (data.packages?.['']) assert.equal(data.packages[''].version, result.next, rel);
      }
      const auth = JSON.parse(fs.readFileSync(path.join(ROOT, 'auth/package.json'), 'utf8'));
      assert.equal(auth.version, '0.0.1');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
