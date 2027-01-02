const axios = require('axios');
const { query, queryOne } = require('../db/pool');
const { decrypt, encrypt } = require('./encryption');
const { getDiscordOAuthConfig } = require('./platformSettings');
const { discordAvatarUrl } = require('./discordProfile');
const logger = require('./logger');

/** Re-fetch Discord profile when avatar/username may be stale. */
const DISCORD_AVATAR_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

function isDiscordAvatarRefreshDue(refreshedAt) {
  if (!refreshedAt) return true;
  const at = refreshedAt instanceof Date ? refreshedAt.getTime() : Date.parse(refreshedAt);
  if (!Number.isFinite(at)) return true;
  return Date.now() - at >= DISCORD_AVATAR_REFRESH_MS;
}

async function exchangeDiscordRefreshToken(refreshToken) {
  const discord = await getDiscordOAuthConfig();
  if (!discord.clientId || !discord.clientSecret) {
    const err = new Error('Discord OAuth not configured');
    err.status = 503;
    throw err;
  }
  const tokenRes = await axios.post(
    'https://discord.com/api/oauth2/token',
    new URLSearchParams({
      client_id: discord.clientId,
      client_secret: discord.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: String(refreshToken)
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
  );
  return tokenRes.data;
}

async function fetchDiscordProfileWithRefreshToken(refreshToken) {
  const tokens = await exchangeDiscordRefreshToken(refreshToken);
  const accessToken = tokens.access_token;
  if (!accessToken) {
    const err = new Error('Discord token refresh failed');
    err.status = 502;
    throw err;
  }
  const userRes = await axios.get('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 10000
  });
  const u = userRes.data;
  return {
    discordId: String(u.id),
    discordUsername: u.global_name || u.username || `discord-${u.id}`,
    discordAvatar: discordAvatarUrl(u),
    refreshToken: tokens.refresh_token || refreshToken
  };
}

async function syncFingerprintsDiscordProfile(discordId, username, avatar) {
  if (!discordId) return;
  await query(
    `UPDATE fingerprints SET
       discord_username = COALESCE($2, discord_username),
       discord_avatar = COALESCE($3, discord_avatar)
     WHERE discord_id = $1`,
    [String(discordId), username || null, avatar || null]
  );
}

async function maybeRefreshDiscordGuestIdentity(identity) {
  if (!identity?.discord_id || !identity.discord_refresh_token_enc) return identity;
  if (!isDiscordAvatarRefreshDue(identity.discord_avatar_refreshed_at)) return identity;

  let refreshToken;
  try {
    refreshToken = decrypt(identity.discord_refresh_token_enc);
  } catch (err) {
    logger.warn('discord_guest_refresh_decrypt_failed', {
      guestIdentityId: identity.id,
      ...logger.errorFields(err)
    });
    return identity;
  }
  if (!refreshToken) return identity;

  try {
    const profile = await fetchDiscordProfileWithRefreshToken(refreshToken);
    const enc = encrypt(profile.refreshToken);
    await query(
      `UPDATE guest_identities SET
         discord_username = COALESCE($2, discord_username),
         discord_avatar = COALESCE($3, discord_avatar),
         discord_refresh_token_enc = $4,
         discord_avatar_refreshed_at = NOW(),
         updated_at = NOW()
       WHERE id = $1`,
      [identity.id, profile.discordUsername, profile.discordAvatar, enc]
    );
    await syncFingerprintsDiscordProfile(identity.discord_id, profile.discordUsername, profile.discordAvatar);
    return queryOne('SELECT * FROM guest_identities WHERE id = $1', [identity.id]);
  } catch (err) {
    logger.warn('discord_guest_avatar_refresh_failed', {
      guestIdentityId: identity.id,
      discordId: identity.discord_id,
      ...logger.errorFields(err)
    });
    return identity;
  }
}

module.exports = {
  DISCORD_AVATAR_REFRESH_MS,
  isDiscordAvatarRefreshDue,
  maybeRefreshDiscordGuestIdentity,
  fetchDiscordProfileWithRefreshToken
};
