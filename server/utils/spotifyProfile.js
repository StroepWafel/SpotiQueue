async function resolveSpotifyDisplayName(instance) {
  const connected = !!(instance.spotify_refresh_token_enc && instance.spotify_user_id);
  if (!connected) return { spotify_user_id: null, spotify_display_name: null };
  return {
    spotify_user_id: instance.spotify_user_id,
    spotify_display_name: instance.spotify_display_name || null
  };
}

module.exports = { resolveSpotifyDisplayName };