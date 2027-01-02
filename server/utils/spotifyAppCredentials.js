const { decrypt: decryptValue } = require('./encryption');
const { queryOne } = require('../db/pool');

/** A secret that no longer decrypts (for example after ENCRYPTION_KEY changed) counts as missing. */
function decrypt(value) {
  try {
    return decryptValue(value);
  } catch {
    return null;
  }
}

function readCredentials(row) {
  const clientId = (row?.spotify_client_id || '').trim();
  const clientSecret = clientId && row.spotify_client_secret_enc ? decrypt(row.spotify_client_secret_enc) : null;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

async function resolveSpotifyAppCredentials(row = {}) {
  if (row.owner_user_id) {
    const owner = await queryOne(
      'SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1',
      [row.owner_user_id]
    );
    const creds = readCredentials(owner);
    if (creds) return { ...creds, source: 'account' };
  }
  const creds = readCredentials(row);
  if (creds) return { ...creds, source: row.owner_user_id ? 'instance_legacy' : 'account' };
  return { clientId: null, clientSecret: null, source: null };
}

async function userHasSpotifyAppReady(user) {
  return !!readCredentials(user);
}

/** Whether the queue has a Spotify connection that can still be read. */
function hasSpotifyConnection(instance) {
  return !!(instance?.spotify_user_id && instance.spotify_refresh_token_enc && decrypt(instance.spotify_refresh_token_enc));
}

module.exports = { resolveSpotifyAppCredentials, userHasSpotifyAppReady, hasSpotifyConnection };
