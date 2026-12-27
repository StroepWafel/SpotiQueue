function isSpotifyCdnUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host.endsWith('.scdn.co') || host.endsWith('.spotifycdn.com') || host === 'i.scdn.co'
  } catch {
    return false
  }
}

/** Same-origin proxy so ColorThief can read pixels (Spotify CDN blocks CORS). */
export function proxiedAlbumArtUrl(imageUrl, slug) {
  if (!imageUrl) return null
  if (!isSpotifyCdnUrl(imageUrl)) return imageUrl
  if (!slug) return imageUrl
  return `/${slug}/api/album-art?url=${encodeURIComponent(imageUrl)}`
}
