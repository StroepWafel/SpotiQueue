const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  parseGuestAuthMode,
  validateGuestAuthModeValue,
  guestAuthModeUsesOAuth,
  computeGuestAuthRequirements
} = require('../../shared/guestAuthModes.cjs');

describe('guestAuthModes', () => {
  it('parses legacy booleans', () => {
    assert.equal(parseGuestAuthMode('true'), 'required');
    assert.equal(parseGuestAuthMode('false'), 'off');
  });

  it('parses canonical modes', () => {
    assert.equal(parseGuestAuthMode('required'), 'required');
    assert.equal(parseGuestAuthMode('supplementary'), 'supplementary');
    assert.equal(parseGuestAuthMode('off'), 'off');
  });

  it('validates config values', () => {
    assert.equal(validateGuestAuthModeValue('supplementary').ok, true);
    assert.equal(validateGuestAuthModeValue('nope').ok, false);
  });

  it('detects oauth usage', () => {
    assert.equal(guestAuthModeUsesOAuth('off'), false);
    assert.equal(guestAuthModeUsesOAuth('required'), true);
    assert.equal(guestAuthModeUsesOAuth('supplementary'), true);
  });

  it('requires all required plus one supplementary', () => {
    const base = {
      googleMode: 'required',
      githubMode: 'supplementary',
      discordMode: 'supplementary',
      googleConfigured: true,
      githubConfigured: true,
      discordConfigured: true,
      hasGoogle: true,
      hasGithub: false,
      hasDiscord: false
    };
    let r = computeGuestAuthRequirements(base);
    assert.equal(r.requiresSupplementaryChoice, true);
    assert.equal(r.optionalGithubAuth, true);
    assert.equal(r.authRequired, true);

    r = computeGuestAuthRequirements({ ...base, hasGithub: true });
    assert.equal(r.requiresSupplementaryChoice, false);
    assert.equal(r.authRequired, false);

    r = computeGuestAuthRequirements({ ...base, hasGoogle: false });
    assert.equal(r.needsGoogleAuth, true);
    assert.equal(r.optionalGithubAuth, false);
  });
});
