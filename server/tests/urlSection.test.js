const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');

describe('urlSection', () => {
  let url;
  before(async () => { url = await loadEsm('shared/urlSection.js'); });

  it('reads and resolves section parameters', () => {
    assert.equal(url.readUrlParam('s', '?p=songs&s=requests'), 'requests');
    assert.equal(url.readUrlParam('s', '?p=songs'), '');
    assert.equal(url.resolveUrlSection('blacklist', ['whitelist', 'blacklist'], 'whitelist'), 'blacklist');
    assert.equal(url.resolveUrlSection('nope', ['whitelist', 'blacklist'], 'whitelist'), 'whitelist');
  });

  it('normalizes admin page and section parameters', async () => {
    const tabs = await loadEsm('admin/src/lib/adminTabs.js');
    assert.deepEqual(tabs.resolveAdminRoute('', 'guests'), { p: 'spotify', s: '' });
    assert.deepEqual(tabs.resolveAdminRoute('host', ''), { p: 'spotify', s: '' });
    assert.deepEqual(tabs.resolveAdminRoute('qr', 'x'), { p: 'qr', s: '' });
    assert.deepEqual(tabs.resolveAdminRoute('queue', 'upcoming'), { p: 'queue', s: 'upcoming' });
    assert.equal(tabs.isAdminPath('/party/admin'), true);
    assert.equal(tabs.isAdminPath('/_admin/'), false);
  });

  it('finds the stacked section a user interacts with', () => {
    const section = { nodeType: 1, id: 'theme-palette', parentElement: null };
    const input = { nodeType: 1, id: 'theme-name', parentElement: section };
    assert.equal(url.sectionFromTarget(input, ['themes', 'palette'], 'theme-'), 'palette');
    assert.equal(url.sectionFromTarget({ nodeType: 1, id: 'other', parentElement: null }, ['themes'], 'theme-'), '');
  });

  it('replaces history entries and clears empty values', () => {
    const calls = [];
    global.window = {
      location: { href: 'http://host/party/admin?p=songs&s=requests' },
      history: { state: null, replaceState: (_s, _t, next) => calls.push(String(next)) }
    };
    url.writeUrlParams({ p: 'config', s: '' });
    url.writeUrlParams({ p: 'songs' });
    delete global.window;
    assert.deepEqual(calls, ['http://host/party/admin?p=config']);
  });
});
