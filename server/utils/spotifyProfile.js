const { query } = require('../db/pool');
const { fetchCurrentUserProfile } = require('./spotify');
const logger = require('./logger');
const { hasSpotifyConnection } = require('./spotifyAppCredentials');

/**
 * Return stored Spotify identity, backfilling display_name via /v1/me when missing.
 * Spotify has no separate public username; display_name is the profile name (may be null).
 */
async function resolveSpotifyDisplayName(instance) {
  if (!hasSpotifyConnection(instance)) {
    return { spotify_user_id: null, spotify_display_name: null };
  }

  const stored = (instance.spotify_display_name || '').trim();
  if (stored && stored !== instance.spotify_user_id) {
    return {
      spotify_user_id: instance.spotify_user_id,
      spotify_display_name: stored
    };
  }

  try {
    const profile = await fetchCurrentUserProfile(instance);
    const displayName = profile.displayName || null;
    const userId = profile.id || instance.spotify_user_id;
    await query(
      `UPDATE instances SET spotify_user_id = $2, spotify_display_name = $3, updated_at = NOW()
       WHERE id = $1`,
      [instance.id, userId, displayName]
    );
    instance.spotify_user_id = userId;
    instance.spotify_display_name = displayName;
    return { spotify_user_id: userId, spotify_display_name: displayName };
  } catch (err) {
    logger.warn('spotify_profile_backfill_failed', {
      instanceId: instance.id,
      ...logger.errorFields(err)
    });
    return {
      spotify_user_id: instance.spotify_user_id,
      spotify_display_name: stored && stored !== instance.spotify_user_id ? stored : null
    };
  }
}

module.exports = { resolveSpotifyDisplayName };
