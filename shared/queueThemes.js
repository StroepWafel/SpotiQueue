/** Queue theme colour fields and built-in themes (ids shared with the server). */

export const THEME_MODES = ['light', 'dark']

export const THEME_COLOR_FIELDS = [
  { key: 'background', label: 'Background' },
  { key: 'foreground', label: 'Text' },
  { key: 'card', label: 'Cards' },
  { key: 'primary', label: 'Brand colour' },
  { key: 'border', label: 'Borders' },
  { key: 'muted', label: 'Muted text' },
  { key: 'accent', label: 'Highlights' }
]

export const BUILT_IN_THEMES = [
  {
    id: 'spotiqueue',
    name: 'SpotiQueue',
    colors: {
      light: {
        background: '#f6f8f7',
        foreground: '#0c120f',
        card: '#ffffff',
        primary: '#1db954',
        border: '#d8dfdb',
        muted: '#5e6e66',
        accent: '#e2e9e6'
      },
      dark: {
        background: '#0a100d',
        foreground: '#f4f6f5',
        card: '#0f1512',
        primary: '#1db954',
        border: '#242e29',
        muted: '#96a69e',
        accent: '#1f2924'
      }
    }
  },
  {
    id: 'sunset',
    name: 'Sunset',
    colors: {
      light: {
        background: '#fdf3ec',
        foreground: '#2a1711',
        card: '#ffffff',
        primary: '#ee6c2e',
        border: '#ead6c9',
        muted: '#8a6a58',
        accent: '#f7e2d3'
      },
      dark: {
        background: '#170d0b',
        foreground: '#faf3ee',
        card: '#221512',
        primary: '#ff8c42',
        border: '#3a231d',
        muted: '#c2a293',
        accent: '#2e1c17'
      }
    }
  },
  {
    id: 'ocean',
    name: 'Ocean',
    colors: {
      light: {
        background: '#eef6fb',
        foreground: '#0c2233',
        card: '#ffffff',
        primary: '#0284c7',
        border: '#cfe2f0',
        muted: '#5d7f99',
        accent: '#dcebf5'
      },
      dark: {
        background: '#08121d',
        foreground: '#eef6fd',
        card: '#0e1c2b',
        primary: '#38bdf8',
        border: '#1d3a56',
        muted: '#9ab4c9',
        accent: '#15293d'
      }
    }
  },
  {
    id: 'berry',
    name: 'Berry',
    colors: {
      light: {
        background: '#faf0f8',
        foreground: '#2b1026',
        card: '#ffffff',
        primary: '#c026d3',
        border: '#ecd4e7',
        muted: '#9a6f93',
        accent: '#f5ddf0'
      },
      dark: {
        background: '#120a11',
        foreground: '#faf0f8',
        card: '#1c0f19',
        primary: '#d946ef',
        border: '#392036',
        muted: '#c3a3bd',
        accent: '#281425'
      }
    }
  }
]

const BUILT_IN_IDS = new Set(BUILT_IN_THEMES.map((t) => t.id))

export function isBuiltInThemeId(id) {
  return BUILT_IN_IDS.has(id)
}

export function builtInThemeById(id) {
  return BUILT_IN_THEMES.find((t) => t.id === id) || null
}

/** Base colours for a newly added custom theme (the SpotiQueue palette). */
export const DEFAULT_COLORS = Object.freeze({
  light: { ...BUILT_IN_THEMES[0].colors.light },
  dark: { ...BUILT_IN_THEMES[0].colors.dark }
})

function parseModeColors(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const colors = {}
  for (const field of THEME_COLOR_FIELDS) {
    const color = value[field.key]
    if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
      colors[field.key] = color.toLowerCase()
    }
  }
  return colors
}

/**
 * Parse stored custom themes into editor shape, filling missing colours from the
 * SpotiQueue palette.
 */
export function parseCustomThemes(raw) {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const themes = []
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
      if (typeof entry.id !== 'string' || isBuiltInThemeId(entry.id)) continue
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      if (!name || name.length > 40) continue
      themes.push({
        id: entry.id,
        name,
        colors: {
          light: { ...DEFAULT_COLORS.light, ...parseModeColors(entry.colors?.light) },
          dark: { ...DEFAULT_COLORS.dark, ...parseModeColors(entry.colors?.dark) }
        }
      })
    }
    return themes
  } catch {
    return []
  }
}

export function newCustomThemeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function newCustomThemeName(existing) {
  const names = new Set((existing || []).map((t) => t.name))
  for (let n = 1; n <= 100; n++) {
    const candidate = n === 1 ? 'Custom theme' : `Custom theme ${n}`
    if (!names.has(candidate)) return candidate
  }
  return `Custom theme ${Date.now()}`
}
