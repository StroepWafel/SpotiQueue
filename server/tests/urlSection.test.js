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
