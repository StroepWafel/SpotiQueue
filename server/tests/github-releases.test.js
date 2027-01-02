const { test } = require('node:test');
const assert = require('node:assert');
const { compareVersions, normalizeTag } = require('../utils/ossVersion');
const { releasesNewerThan, pickLatestRelease } = require('../utils/githubReleases');

test('normalizeTag strips leading v', () => {
  assert.strictEqual(normalizeTag('v1.2.3'), '1.2.3');
});

test('compareVersions orders semver tags', () => {
  assert.strictEqual(compareVersions('1.1.0', '1.0.0'), 1);
  assert.strictEqual(compareVersions('v1.0.0', '1.0.1'), -1);
  assert.strictEqual(compareVersions('2.0.0', '2.0.0'), 0);
});

test('releasesNewerThan respects acknowledged tag', () => {
  const releases = [
    { tag: 'v1.0.0', name: '1.0.0' },
    { tag: 'v1.1.0', name: '1.1.0' },
    { tag: 'v1.2.0', name: '1.2.0' }
  ];
  const newer = releasesNewerThan(releases, 'v1.0.0');
  assert.deepStrictEqual(newer.map((r) => r.tag), ['v1.1.0', 'v1.2.0']);
});

test('pickLatestRelease chooses highest version', () => {
  const releases = [
    { tag: '1.0.0' },
    { tag: '1.2.0' },
    { tag: '1.1.0' }
  ];
  assert.strictEqual(pickLatestRelease(releases).tag, '1.2.0');
});
test('getRunningCommit reads loose, packed and detached refs', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { getRunningCommit } = require('../utils/ossVersion');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-git-'));
  const sha = 'a'.repeat(40);
  try {
    assert.strictEqual(getRunningCommit(root), '');
    fs.mkdirSync(path.join(root, '.git/refs/heads'), { recursive: true });
    fs.writeFileSync(path.join(root, '.git/HEAD'), 'ref: refs/heads/main\n');
    fs.writeFileSync(path.join(root, '.git/packed-refs'), `# pack\n${sha} refs/heads/main\n`);
    assert.strictEqual(getRunningCommit(root), sha);
    fs.writeFileSync(path.join(root, '.git/refs/heads/main'), `${'b'.repeat(40)}\n`);
    assert.strictEqual(getRunningCommit(root), 'b'.repeat(40));
    fs.writeFileSync(path.join(root, '.git/HEAD'), `${sha}\n`);
    assert.strictEqual(getRunningCommit(root), sha);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reads the commit of a worktree or Docker image and the release a checkout contains', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { execFileSync } = require('child_process');
  const { getRunningCommit, getCheckoutRelease } = require('../utils/ossVersion');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-repo-'));
  const repo = path.join(tmp, 'repo');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    fs.mkdirSync(repo);
    git('init', '-q', '-b', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'one');
    assert.strictEqual(getCheckoutRelease(repo), '');
    git('tag', 'v1.9.0');
    git('tag', '-a', 'v1.10.0', '-m', 'annotated');
    git('tag', 'v2.0.0-beta');
    git('commit', '-q', '--allow-empty', '-m', 'two');
    const head = git('rev-parse', 'HEAD');
    assert.strictEqual(getCheckoutRelease(repo), 'v1.10.0');

    const tree = path.join(tmp, 'tree');
    git('worktree', 'add', '-q', '-b', 'other', tree);
    assert.strictEqual(getRunningCommit(tree), head);
    assert.strictEqual(getCheckoutRelease(tree), 'v1.10.0');

    const image = path.join(tmp, 'image');
    fs.mkdirSync(image);
    fs.writeFileSync(path.join(image, '.build-commit'), head);
    assert.strictEqual(getRunningCommit(image), head);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
