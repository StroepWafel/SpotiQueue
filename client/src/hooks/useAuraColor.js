import { useState, useEffect, useRef } from 'react'
import { getColorSync } from 'colorthief'
import { getInstanceSlug } from '@/lib/api'

function isSpotifyCdnUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host.endsWith('.scdn.co') || host.endsWith('.spotifycdn.com') || host === 'i.scdn.co'
  } catch {
    return false
  }
}

/** Same-origin proxy so ColorThief can read pixels (Spotify CDN blocks CORS). */
export function proxiedAlbumArtUrl(imageUrl) {
  if (!imageUrl) return null
  if (!isSpotifyCdnUrl(imageUrl)) return imageUrl
  const slug = getInstanceSlug()
  if (!slug) return imageUrl
  return `/${slug}/api/album-art?url=${encodeURIComponent(imageUrl)}`
}

export function useAuraColor(imageUrl) {
  const [rgb, setRgb] = useState(null)
  const prevUrlRef = useRef(null)

  useEffect(() => {
    if (!imageUrl) {
      prevUrlRef.current = null
      setRgb(null)
      return
    }
    if (imageUrl === prevUrlRef.current) return
    prevUrlRef.current = imageUrl

    let cancelled = false
    const sampleUrl = proxiedAlbumArtUrl(imageUrl)
    const img = new Image()
    img.crossOrigin = 'anonymous'

    const sampleDominant = () => {
      if (cancelled) return
      try {
        const color = getColorSync(img, { colorSpace: 'rgb', quality: 8 })
        if (!color) {
          setRgb(null)
          return
        }
        const { r, g, b } = color.rgb()
        setRgb([r, g, b])
      } catch {
        setRgb(null)
      }
    }

    img.onerror = () => {
      if (!cancelled) setRgb(null)
    }

    img.onload = () => {
      sampleDominant()
    }

    img.src = sampleUrl
    if (img.complete && img.naturalWidth > 0) {
      sampleDominant()
    }

    return () => { cancelled = true }
  }, [imageUrl])

  return rgb ? rgb.join(', ') : null
}
