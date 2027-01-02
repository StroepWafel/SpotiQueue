const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { hashBinderToken } = require('../utils/guestOAuthState');

describe('spotifyOwnerOAuth completion auth', () => {
  const saved = {};

  before(() => {
    for (const key of ['NODE_ENV', 'BASE_DOMAIN', 'PUBLIC_ORIGIN', 'ALLOW_INSECURE_DEV']) {
      saved[key] = process.env[key];
    }
  });

  after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    delete require.cache[require.resolve('../utils/runtime')];
    delete require.cache[require.resolve('../utils/spotifyOwnerOAuth')];
  });

  function load() {
    delete require.cache[require.resolve('../utils/runtime')];
    delete require.cache[require.resolve('../utils/spotifyOwnerOAuth')];
    return require('../utils/spotifyOwnerOAuth');
  }

  const instance = {
    owner_user_id: 42,
    spotify_oauth_binder_hash: hashBinderToken('binder-token-abc')
  };

  it('requires owner session in hardened runtime', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_INSECURE_DEV;
    const { verifySpotifyOAuthCompletionAuth } = load();
    assert.deepEqual(verifySpotifyOAuthCompletionAuth({ session: {} }, instance), {
      ok: false,
      reason: 'owner_session_required'
    });
    assert.deepEqual(
      verifySpotifyOAuthCompletionAuth({ session: { userId: 42 } }, instance),
      { ok: true }
    );
  });

  it('rejects mismatched owner session', () => {
    process.env.NODE_ENV = 'production';
    const { verifySpotifyOAuthCompletionAuth } = load();
    assert.deepEqual(
      verifySpotifyOAuthCompletionAuth({ session: { userId: 99 } }, instance),
      { ok: false, reason: 'owner_session_mismatch' }
    );
  });

  it('accepts binder cookie in non-hardened runtime without session', () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_INSECURE_DEV = '1';
    delete process.env.BASE_DOMAIN;
    delete process.env.PUBLIC_ORIGIN;
    const { verifySpotifyOAuthCompletionAuth } = load();
    assert.deepEqual(
      verifySpotifyOAuthCompletionAuth(
        { session: {}, cookies: { spotify_oauth_binder: 'binder-token-abc' } },
        instance
      ),
      { ok: true }
    );
  });

  it('rejects missing binder in non-hardened runtime', () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_INSECURE_DEV = '1';
    delete process.env.BASE_DOMAIN;
    delete process.env.PUBLIC_ORIGIN;
    const { verifySpotifyOAuthCompletionAuth } = load();
    assert.deepEqual(verifySpotifyOAuthCompletionAuth({ session: {} }, instance), {
      ok: false,
      reason: 'binder_required'
    });
  });

  it('hands a loopback callback back to the public origin once', () => {
    const { loopbackHandoffUrl } = load();
    const cb = 'http://127.0.0.1:3000/api/platform/account/spotify/callback';
    const req = (host, query = { code: 'c', state: 's' }, session = {}) => ({ session, cookies: {}, query, get: () => host });
    const url = new URL(loopbackHandoffUrl(req('127.0.0.1:3000'), cb, 'http://localhost:3000'));
    assert.equal(url.origin, 'http://localhost:3000');
    assert.equal(url.searchParams.get('code'), 'c');
    assert.equal(loopbackHandoffUrl(req('localhost:3000'), cb, 'http://localhost:3000'), null);
    assert.equal(loopbackHandoffUrl(req('127.0.0.1:3000', { code: 'c', state: 's', handoff: '1' }), cb, 'http://localhost:3000'), null);
    assert.equal(loopbackHandoffUrl(req('127.0.0.1:3000', undefined, { userId: 1 }), cb, 'http://localhost:3000'), null);
    assert.equal(loopbackHandoffUrl(req('127.0.0.1:3000'), cb, 'http://127.0.0.1:3000'), null);
  });
});
