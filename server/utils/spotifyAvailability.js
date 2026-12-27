const MESSAGES = {
  not_configured: 'The host has not set up Spotify for this queue yet.',
  not_connected: 'The host has not connected Spotify to this queue yet.',
  invalid_credentials: 'This queue cannot reach Spotify right now. The host needs to check the Spotify settings.',
  reconnect_required: 'This queue lost its Spotify connection. The host needs to reconnect Spotify.',
  unreachable: 'Spotify is not responding right now. Try again in a moment.'
};

/** Map a Spotify setup error to a guest-facing state, or null for unrelated errors. */
function spotifyStateFromError(error) {
  if (!error?.spotifyUnavailable) return null;
  const state = String(error.code || '').replace(/^spotify_/, '');
  return MESSAGES[state] ? state : 'unreachable';
}

function spotifyMessage(state) {
  return MESSAGES[state] || null;
}

function unavailableQueue(state) {
  return {
    currently_playing: null,
    queue: [],
    spotify: { available: false, state, message: spotifyMessage(state) }
  };
}

module.exports = { spotifyStateFromError, spotifyMessage, unavailableQueue };
