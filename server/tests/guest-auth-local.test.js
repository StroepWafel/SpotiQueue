const test = require('node:test');
const assert = require('node:assert/strict');

/** Pure logic mirrored from getGuestAuthRequirements (local guest path). */
function needsLocalGuestAuth({ requireLocalAuth, fingerprint }) {
  const hasGithubAuth = !!fingerprint?.github_id;
  const hasGoogleAuth = !!fingerprint?.google_id;
  const hasLocalAuth = !!(fingerprint?.guest_local_username && fingerprint?.password_hash);
  const needsLocalAuth = requireLocalAuth && !hasLocalAuth && !hasGithubAuth && !hasGoogleAuth;
  return { needsLocalAuth, authRequired: needsLocalAuth };
}

test('local guest auth required when enabled and not signed in', () => {
  const result = needsLocalGuestAuth({ requireLocalAuth: true, fingerprint: { id: 'fp' } });
  assert.equal(result.needsLocalAuth, true);
  assert.equal(result.authRequired, true);
});

test('local guest auth not required when password present', () => {
  const result = needsLocalGuestAuth({
    requireLocalAuth: true,
    fingerprint: { guest_local_username: 'dj', password_hash: 'hash' }
  });
  assert.equal(result.needsLocalAuth, false);
});