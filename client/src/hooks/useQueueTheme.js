import { useEffect, useState } from 'react'
import axios from '@/lib/api'

const STYLE_ID = 'spotiqueue-queue-theme'

/** HSL triplets for each built-in preset. The default preset uses the product tokens. */
const PRESETS = {
  sunset: { hue: 22, accent: '16 85% 52%', accentDark: '18 90% 58%' },
  ocean: { hue: 210, accent: '210 80% 48%', accentDark: '208 85% 56%' },
  berry: { hue: 300, accent: '305 55% 45%', accentDark: '310 60% 56%' }
}

function palette({ hue, accent, accentDark }, dark) {
  const primary = dark ? accentDark : accent
  const vars = dark
    ? {
        background: `${hue} 22% 6%`,
        foreground: `${hue} 12% 96%`,
        card: `${hue} 18% 9%`,
        'card-foreground': `${hue} 12% 96%`,
        secondary: `${hue} 14% 13%`,
        'secondary-foreground': `${hue} 12% 96%`,
        muted: `${hue} 14% 13%`,
        'muted-foreground': `${hue} 10% 64%`,
        accent: `${hue} 14% 15%`,
        'accent-foreground': `${hue} 12% 96%`,
        border: `${hue} 12% 18%`,
        input: `${hue} 12% 18%`
      }
    : {
        background: `${hue} 30% 97%`,
        foreground: `${hue} 25% 8%`,
        card: '0 0% 100%',
        'card-foreground': `${hue} 25% 8%`,
        secondary: `${hue} 20% 92%`,
        'secondary-foreground': `${hue} 25% 12%`,
        muted: `${hue} 20% 92%`,
        'muted-foreground': `${hue} 12% 38%`,
        accent: `${hue} 22% 90%`,
        'accent-foreground': `${hue} 25% 12%`,
        border: `${hue} 16% 86%`,
        input: `${hue} 16% 86%`
      }
  vars.primary = primary
  vars.ring = primary
  return Object.entries(vars).map(([key, value]) => `--${key}: ${value};`).join(' ')
}

export function useQueueTheme() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    axios.get('/api/config/public')
      .then((res) => {
        if (cancelled) return
        const preset = PRESETS[res.data?.queue_theme_preset]
        let el = document.getElementById(STYLE_ID)
        if (!preset) {
          el?.remove()
          return
        }
        if (!el) {
          el = document.createElement('style')
          el.id = STYLE_ID
          document.head.appendChild(el)
        }
        el.textContent = `html.light{${palette(preset, false)}}html.dark{${palette(preset, true)}}`
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return ready
}
