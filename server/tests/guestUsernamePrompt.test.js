const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  shouldPromptGuestUsername,
  guestUsernamePromptRequired
} = require('../utils/guest-auth');

describe('guest username prompt order', () => {
  const authOn = { instanceRequiresAuth: true };
  const authOff = { instanceRequiresAuth: false };
  const fp = { username: null };
  const fpNamed = { username: 'Alex' };

  it('defers username while required OAuth is incomplete', () => {
    assert.equal(shouldPromptGuestUsername(true, authOn, false), false);
    assert.equal(guestUsernamePromptRequired(true, authOn, false, fp), false);
  });

  it('prompts after required OAuth is satisfied', () => {
    assert.equal(shouldPromptGuestUsername(true, authOn, true), true);
    assert.equal(guestUsernamePromptRequired(true, authOn, true, fp), true);
    assert.equal(guestUsernamePromptRequired(true, authOn, true, fpNamed), false);
  });

  it('prompts immediately when OAuth is not required', () => {
    assert.equal(guestUsernamePromptRequired(true, authOff, false, fp), true);
  });
});
