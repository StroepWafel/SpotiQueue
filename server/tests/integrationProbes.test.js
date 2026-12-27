const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  interpretGoogleTokenProbe,
  interpretGithubTokenProbe,
  interpretDiscordTokenProbe,
  isTransientProbeError,
  OAUTH_PROBE_CACHE_TTL_MS,
  PROBE_FAILURE_CACHE_TTL_MS,
  PROBE_CACHE_TTL_MS
} = require('../utils/integrationProbes');

describe('integrationProbes', () => {
  it('accepts Google invalid_grant', () => {
    const r = interpretGoogleTokenProbe({ error: 'invalid_grant' });
    assert.equal(r.ok, true);
    assert.equal(r.probe, 'token_exchange');
  });

  it('accepts Google invalid_request as reachable token endpoint', () => {
    const r = interpretGoogleTokenProbe({ error: 'invalid_request' });
    assert.equal(r.ok, true);
  });

  it('rejects Google invalid_client', () => {
    const r = interpretGoogleTokenProbe({ error: 'invalid_client' });
    assert.equal(r.ok, false);
  });

  it('accepts GitHub bad_verification_code', () => {
    const r = interpretGithubTokenProbe({ error: 'bad_verification_code' });
    assert.equal(r.ok, true);
  });

  it('accepts GitHub invalid_request as reachable token endpoint', () => {
    const r = interpretGithubTokenProbe({ error: 'invalid_request' });
    assert.equal(r.ok, true);
  });

  it('accepts Discord invalid_grant', () => {
    const r = interpretDiscordTokenProbe({ error: 'invalid_grant' });
    assert.equal(r.ok, true);
    assert.equal(r.probe, 'token_exchange');
  });

  it('accepts Discord invalid_request as reachable token endpoint', () => {
    const r = interpretDiscordTokenProbe({ error: 'invalid_request' });
    assert.equal(r.ok, true);
  });

  it('treats timeouts and marked transient errors as transient', () => {
    const timeout = new Error('The operation was aborted due to timeout');
    timeout.name = 'TimeoutError';
    assert.equal(isTransientProbeError(timeout), true);

    const marked = new Error('Discord token endpoint HTTP 429');
    marked.transient = true;
    assert.equal(isTransientProbeError(marked), true);

    assert.equal(isTransientProbeError(new Error('Invalid Discord OAuth client credentials')), false);
  });

  it('keeps OAuth success cache longer than email and failures', () => {
    assert.ok(OAUTH_PROBE_CACHE_TTL_MS >= 60_000);
    assert.ok(OAUTH_PROBE_CACHE_TTL_MS > PROBE_CACHE_TTL_MS);
    assert.ok(PROBE_FAILURE_CACHE_TTL_MS < PROBE_CACHE_TTL_MS);
    assert.ok(PROBE_FAILURE_CACHE_TTL_MS < OAUTH_PROBE_CACHE_TTL_MS);
  });
});
