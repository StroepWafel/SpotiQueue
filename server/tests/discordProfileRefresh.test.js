const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  DISCORD_AVATAR_REFRESH_MS,
  isDiscordAvatarRefreshDue
} = require('../utils/discordProfileRefresh');

describe('discordProfileRefresh', () => {
  it('treats missing refreshed_at as due', () => {
    assert.equal(isDiscordAvatarRefreshDue(null), true);
    assert.equal(isDiscordAvatarRefreshDue(undefined), true);
  });

  it('refreshes after one week', () => {
    const fresh = new Date(Date.now() - DISCORD_AVATAR_REFRESH_MS + 60_000);
    assert.equal(isDiscordAvatarRefreshDue(fresh), false);
    const stale = new Date(Date.now() - DISCORD_AVATAR_REFRESH_MS - 1000);
    assert.equal(isDiscordAvatarRefreshDue(stale), true);
  });
});
