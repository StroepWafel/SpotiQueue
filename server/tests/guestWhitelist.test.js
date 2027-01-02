const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveGuestVerifiedEmail,
  oauthIdsFromGuestIdentity
} = require('../utils/guestWhitelist');

describe('guest whitelist helpers', () => {
  it('prefers verified_email on guest identity', () => {
    const email = resolveGuestVerifiedEmail(
      { username: 'other@example.com' },
      { verified_email: 'Guest@Example.com' }
    );
    assert.equal(email, 'guest@example.com');
  });

  it('falls back to google username when it is an email', () => {
    const email = resolveGuestVerifiedEmail(
      null,
      { google_username: 'Guest@Example.com' }
    );
    assert.equal(email, 'guest@example.com');
  });

  it('does not fall back to fingerprint username (self-declared)', () => {
    const email = resolveGuestVerifiedEmail(
      { username: 'Guest@Example.com' },
      null
    );
    assert.equal(email, null);
  });

  it('returns null when no email-like value exists', () => {
    const email = resolveGuestVerifiedEmail(
      { username: 'dj-room-1' },
      { github_username: 'octocat' }
    );
    assert.equal(email, null);
  });

  it('extracts OAuth provider ids for allowlist snapshot', () => {
    const ids = oauthIdsFromGuestIdentity({
      google_id: 'g1',
      github_id: 'gh1',
      discord_id: null
    });
    assert.equal(ids.allowed_google_id, 'g1');
    assert.equal(ids.allowed_github_id, 'gh1');
    assert.equal(ids.allowed_discord_id, null);
  });
});
