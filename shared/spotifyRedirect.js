const CALLBACK_PATH = '/api/platform/account/spotify/callback';

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function isLoopbackHostname(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]';
}

function isLoopbackRedirect(redirectUri) {
  const url = parse(redirectUri);
  return !!url && url.protocol === 'http:' && isLoopbackHostname(url.hostname);
}

/**
 * Describe why a loopback Spotify redirect is in use.
 * kind is 'network' when the install is reached over a non-loopback HTTP
 * address, 'local' when only localhost was swapped for 127.0.0.1.
 */
export function describeSpotifyRedirect({ redirectUri, redirectFallbackFrom }, location) {
  if (!isLoopbackRedirect(redirectUri)) return null;
  const source = parse(redirectFallbackFrom);
  if (source && !isLoopbackHostname(source.hostname)) return { kind: 'network', origin: source.origin };
  if (location && !isLoopbackHostname(location.hostname)) return { kind: 'network', origin: location.origin };
  return source ? { kind: 'local', origin: source.origin } : null;
}

/** True when Spotify's redirect will not reach this server from the current browser. */
export function needsManualSpotifyCallback(redirectUri, location) {
  const url = parse(redirectUri);
  return isLoopbackRedirect(redirectUri) && url.pathname === CALLBACK_PATH && !isLoopbackHostname(location?.hostname);
}

/**
 * Turn the loopback address Spotify redirected to into a same-origin callback
 * path. Returns null when the pasted value is not a Spotify callback.
 */
export function manualSpotifyCallbackPath(pasted) {
  const url = parse(String(pasted || '').trim());
  if (!url || url.pathname !== CALLBACK_PATH) return null;
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state) return null;
  return `${CALLBACK_PATH}?${new URLSearchParams({ code, state })}`;
}
