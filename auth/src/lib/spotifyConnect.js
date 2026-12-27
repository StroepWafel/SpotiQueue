import { getInstanceAdminUrl } from '@/lib/api'
import { needsManualSpotifyCallback } from '@shared/spotifyRedirect.js'

/** Over plain HTTP on a network address, the admin Spotify tab walks through the loopback callback. */
export function spotifyConnectTarget(data, slug) {
  if (needsManualSpotifyCallback(data.redirectUri, window.location)) return `${getInstanceAdminUrl(slug)}?p=spotify`
  return data.authUrl
}
