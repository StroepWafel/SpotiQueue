const { decrypt: decryptValue } = require('./encryption');

/** A secret that no longer decrypts (for example after ENCRYPTION_KEY changed) counts as missing. */
function decrypt(value) {
  try {
    return decryptValue(value);
  } catch {
    return null;
  }
}
const { queryOne } = require('../db/pool');
const { isSpotifyByoRequired, getPlatformSpotifyAppCredentials } = require('./platformSettings');

async function resolveSpotifyAppCredentials(row = {}) {
  const requireByo = await isSpotifyByoRequired();

  if (row.owner_user_id) {
    const owner = await queryOne(
      'SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1',
      [row.owner_user_id]
    );
    if (owner?.spotify_client_id && owner?.spotify_client_secret_enc) {
      const clientId = owner.spotify_client_id.trim();
      const clientSecret = decrypt(owner.spotify_client_secret_enc);
      if (clientId && clientSecret) {
        return { clientId, clientSecret, source: 'account', requireByo };
      }
    }
  }

  let clientId = (row.spotify_client_id || '').trim();
  let secretEnc = row.spotify_client_secret_enc || null;
  const clientSecret = secretEnc ? decrypt(secretEnc) : null;
  if (clientId && clientSecret) {
    return { clientId, clientSecret, source: 'account', requireByo };
  }

  if (!requireByo) {
    const platform = await getPlatformSpotifyAppCredentials();
    if (platform.clientId && platform.clientSecret) {
      return { ...platform, source: 'platform', requireByo };
    }
  }

  return { clientId: null, clientSecret: null, source: null, requireByo };
}

async function userHasSpotifyAppReady(user) {
  const requireByo = await isSpotifyByoRequired();
  if (!requireByo) {
    const platform = await getPlatformSpotifyAppCredentials();
    return !!(platform.clientId && platform.clientSecret);
  }
  return !!(user?.spotify_client_id && user?.spotify_client_secret_enc);
}

module.exports = { resolveSpotifyAppCredentials, userHasSpotifyAppReady };