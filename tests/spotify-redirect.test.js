const test = require('node:test');
const assert = require('node:assert');
const { toSpotifyRedirectUri } = require('../server/utils/domains');

const PATH = '/api/platform/account/spotify/callback';

test('toSpotifyRedirectUri keeps HTTPS and loopback and rewrites other HTTP hosts', () => {
  assert.equal(toSpotifyRedirectUri(`https://queue.example.com${PATH}`), `https://queue.example.com${PATH}`);
  assert.equal(toSpotifyRedirectUri(`http://127.0.0.1:3000${PATH}`), `http://127.0.0.1:3000${PATH}`);
  assert.equal(toSpotifyRedirectUri(`http://[::1]:3000${PATH}`), `http://[::1]:3000${PATH}`);
  assert.equal(toSpotifyRedirectUri(`http://localhost:3000${PATH}`), `http://127.0.0.1:3000${PATH}`);
  assert.equal(toSpotifyRedirectUri(`http://192.168.0.195:3000${PATH}`), `http://127.0.0.1:3000${PATH}`);
});

test('Spotify redirect fallback is described and handled for LAN browsers', async () => {
  const { describeSpotifyRedirect, needsManualSpotifyCallback } = await import('../shared/spotifyRedirect.js');
  const redirectUri = `http://127.0.0.1:3000${PATH}`;
  const lan = new URL('http://192.168.0.195:3000/account/');
  const local = new URL('http://localhost:3000/account/');

  assert.deepEqual(describeSpotifyRedirect({ redirectUri, redirectFallbackFrom: lan.origin }, lan), { kind: 'network', origin: lan.origin });
  assert.deepEqual(describeSpotifyRedirect({ redirectUri, redirectFallbackFrom: local.origin }, local), { kind: 'local', origin: local.origin });
  assert.equal(describeSpotifyRedirect({ redirectUri: `https://queue.example.com${PATH}` }, lan), null);

  assert.equal(needsManualSpotifyCallback(redirectUri, lan), true);
  assert.equal(needsManualSpotifyCallback(redirectUri, local), false);
  assert.equal(needsManualSpotifyCallback(`https://queue.example.com${PATH}`, lan), false);
});

test('manualSpotifyCallbackPath only forwards code and state to the callback', async () => {
  const { manualSpotifyCallbackPath } = await import('../shared/spotifyRedirect.js');
  assert.equal(
    manualSpotifyCallbackPath(` http://127.0.0.1:3000${PATH}?code=abc&state=xyz&next=//evil `),
    `${PATH}?code=abc&state=xyz`
  );
  assert.equal(manualSpotifyCallbackPath(`http://127.0.0.1:3000${PATH}?error=access_denied&state=xyz`), null);
  assert.equal(manualSpotifyCallbackPath('http://127.0.0.1:3000/other?code=a&state=b'), null);
  assert.equal(manualSpotifyCallbackPath('not a url'), null);
});
