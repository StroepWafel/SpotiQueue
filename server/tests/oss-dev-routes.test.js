const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  isAdminPagePath,
  isClientPagePath,
  isClientViteAssetPath
} = require('../createOssApp');

describe('OSS unified dev route helpers', () => {
  it('detects instance admin pages', () => {
    assert.strictEqual(isAdminPagePath('/party/admin'), true);
    assert.strictEqual(isAdminPagePath('/party/admin/'), true);
    assert.strictEqual(isAdminPagePath('/party/admin/settings'), true);
    assert.strictEqual(isAdminPagePath('/account/admin'), false);
    assert.strictEqual(isAdminPagePath('/api/admin'), false);
  });

  it('detects guest client SPA paths', () => {
    assert.strictEqual(isClientPagePath('/party'), true);
    assert.strictEqual(isClientPagePath('/party/display'), true);
    assert.strictEqual(isClientPagePath('/party/anything'), true);
    assert.strictEqual(isClientPagePath('/apiary'), true);
    assert.strictEqual(isClientPagePath('/accounting'), true);
    assert.strictEqual(isClientPagePath('/srcfoo'), true);
    assert.strictEqual(isClientPagePath('/api/health'), false);
    assert.strictEqual(isClientPagePath('/party/api/queue'), false);
    assert.strictEqual(isClientPagePath('/logo.png'), false);
    assert.strictEqual(isClientPagePath('/src/main.jsx'), false);
    assert.strictEqual(isClientPagePath('/src/bigscreen'), true);
    assert.strictEqual(isClientPagePath('/party/admin'), false);
    assert.strictEqual(isClientPagePath('/account/login'), false);
    assert.strictEqual(isClientPagePath('/'), false);
  });

  it('detects client Vite asset paths', () => {
    assert.strictEqual(isClientViteAssetPath('/@vite/client'), true);
    assert.strictEqual(isClientViteAssetPath('/@react-refresh'), true);
    assert.strictEqual(isClientViteAssetPath('/src/main.jsx'), true);
    assert.strictEqual(isClientViteAssetPath('/_admin/@vite/client'), false);
  });

  it('serves every app from one port without Vite proxies', () => {
    const fs = require('fs');
    const path = require('path');
    const root = path.join(__dirname, '../..');
    for (const app of ['client', 'admin', 'auth']) {
      assert.doesNotMatch(fs.readFileSync(path.join(root, app, 'vite.config.js'), 'utf8'), /proxy/);
    }
    const { scripts } = require('../../package.json');
    assert.equal(scripts['dev:split'], undefined);
    assert.equal(scripts['start:legacy'], undefined);
    assert.strictEqual(isClientPagePath('/party/apix'), true);
  });
});
