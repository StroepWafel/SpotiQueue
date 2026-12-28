/**
 * Per-queue guest theme application.
 * Colours arrive as hex from GET /api/config/public (`{ light: {...}, dark: {...} }`);
 * converted to HSL triplets so they slot into the existing `hsl(var(--x) / <alpha>)`
 * token system. The bigscreen follows the html light/dark class (switched from its
 * footer) and remaps its white-on-ink utility classes to the matching palette.
 */

const THEME_STYLE_ID = 'spotiqueue-queue-theme'
const THEME_META_SELECTOR = 'meta[name="theme-color"]'

/** Config colour key -> CSS variable name (without the leading --). */
const COLOR_VARS = {
  background: 'background',
  foreground: 'foreground',
  card: 'card',
  primary: 'primary',
  border: 'border',
  muted: 'muted-foreground',
  accent: 'accent'
}

/** Fallbacks for the bigscreen when a colour key is missing from a palette. */
const DISPLAY_FALLBACKS = {
  background: '#0a100d',
  foreground: '#f4f6f5',
  card: '#0f1512',
  border: '#242e29',
  muted: '#96a69e',
  accent: '#1f2924'
}

/** Default bigscreen palettes used when the queue has no custom theme. */
const DISPLAY_DEFAULT_COLORS = Object.freeze({
  light: {
    background: '#f6f8f7',
    foreground: '#0c120f',
    card: '#ffffff',
    border: '#d8dfdb',
    muted: '#5e6e66',
    accent: '#e2e9e6'
  },
  dark: { ...DISPLAY_FALLBACKS }
})

let defaultMetaThemeColor = null

function hexToHslTriplet(hex) {
  const value = String(hex).replace('#', '')
  const r = parseInt(value.slice(0, 2), 16) / 255
  const g = parseInt(value.slice(2, 4), 16) / 255
  const b = parseInt(value.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`
}

function paletteDeclarations(colors) {
  const decls = Object.entries(colors)
    .filter(([key]) => COLOR_VARS[key])
    .map(([key, hex]) => `--${COLOR_VARS[key]}: ${hexToHslTriplet(hex)};`)
  if (colors.primary) {
    const primaryTriplet = hexToHslTriplet(colors.primary)
    decls.push(`--ring: ${primaryTriplet};`)
  }
  return decls.join(' ')
}

function hasColors(colors) {
  return !!colors && Object.keys(colors).length > 0
}

/**
 * Bigscreen uses literal white-on-ink utility classes instead of tokens. Remap the
 * white surfaces to the theme palette per mode (`html.light` / `html.dark`, toggled
 * from the bigscreen footer) while leaving the QR plate (`bg-white`, no alpha
 * suffix) untouched so it stays scannable. QR / Up Next pills keep fixed
 * white-on-ink translucency (see design-guest-queue.mdc); only the shell and
 * typography follow the queue theme.
 */
function displayPillRules(modeClass) {
  if (modeClass === '.light') {
    return `${modeClass} .bg-ink .display-pill{background-color:hsl(0 0% 0% / 0.06);border-color:hsl(0 0% 0% / 0.12)}`
  }
  return `${modeClass} .bg-ink .display-pill{background-color:hsl(0 0% 100% / 0.04);border-color:hsl(0 0% 100% / 0.10)}`
}

function hexToRgbTriplet(hex) {
  const value = String(hex).replace('#', '')
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)).join(', ')
}

/** Recolour the fixed brand green on the bigscreen. Without a primary it stays green. */
function displayBrandRules(modeClass, primary) {
  if (!primary) return ''
  const brand = hexToHslTriplet(primary)
  return `
${modeClass} .bg-ink{--display-brand:${hexToRgbTriplet(primary)}}
${modeClass} .bg-ink .bg-brand{background-color:hsl(${brand})}
${modeClass} .bg-ink [class*="bg-brand/"]{background-color:hsl(${brand} / 0.15)}
${modeClass} .bg-ink .text-brand{color:hsl(${brand})}
${modeClass} .bg-ink [class*="hover:bg-brand-dark"]:hover{background-color:color-mix(in srgb, hsl(${brand}) 84%, black)}`
}

function displayRulesFor(modeClass, colors) {
  const bg = hexToHslTriplet(colors.background || DISPLAY_FALLBACKS.background)
  const fg = hexToHslTriplet(colors.foreground || DISPLAY_FALLBACKS.foreground)
  const card = hexToHslTriplet(colors.card || DISPLAY_FALLBACKS.card)
  const border = hexToHslTriplet(colors.border || DISPLAY_FALLBACKS.border)
  const muted = hexToHslTriplet(colors.muted || DISPLAY_FALLBACKS.muted)
  return `
${modeClass} .bg-ink{background-color:hsl(${bg});color:hsl(${fg})}
${modeClass} .bg-ink [class*="bg-ink/"]{background-color:hsl(${bg} / 0.95)}
${displayPillRules(modeClass)}
${modeClass} .bg-ink [class*="bg-white/"]{background-color:hsl(${card} / 0.08)}
${modeClass} .bg-ink [class*="border-white/"]{border-color:hsl(${border} / 0.45)}
${modeClass} .bg-ink [class*="text-white/"]{color:hsl(${muted} / 0.9)}
${modeClass} .bg-ink .text-white{color:hsl(${fg})}${displayBrandRules(modeClass, colors.primary)}`
}

function setMetaThemeColor(hex) {
  const meta = document.querySelector(THEME_META_SELECTOR)
  if (!meta) return
  if (defaultMetaThemeColor === null) {
    defaultMetaThemeColor = meta.getAttribute('content') || ''
  }
  meta.setAttribute('content', hex || defaultMetaThemeColor)
}

/**
 * Build the injected stylesheet for a resolved theme palette pair. Pure, exported for
 * regression checks (the bigscreen rules must stay hsl()-wrapped and mode-scoped).
 * @param {{ light?: object, dark?: object }|null} colors hex colour maps
 */
export function buildQueueThemeCss(colors) {
  const light = hasColors(colors?.light) ? colors.light : null
  const dark = hasColors(colors?.dark) ? colors.dark : null
  if (!light && !dark) return ''
  return [
    light ? `.light{${paletteDeclarations(light)}}` : '',
    dark ? `.dark{${paletteDeclarations(dark)}}` : '',
    light ? displayRulesFor('.light', light) : '',
    dark ? displayRulesFor('.dark', dark) : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * Build bigscreen-only display rules for both modes. The light/dark switch always
 * works, using default palettes when the queue has no custom theme.
 * @param {{ light?: object, dark?: object }|null} colors hex colour maps or null
 */
export function buildDisplayCss(colors) {
  const light = { ...DISPLAY_DEFAULT_COLORS.light, ...(colors?.light || {}) }
  const dark = { ...DISPLAY_DEFAULT_COLORS.dark, ...(colors?.dark || {}) }
  return [displayRulesFor('.light', light), displayRulesFor('.dark', dark)].join('\n')
}

function injectStyle(css) {
  let el = document.getElementById(THEME_STYLE_ID)
  if (!el) {
    el = document.createElement('style')
    el.id = THEME_STYLE_ID
    document.head.appendChild(el)
  }
  el.textContent = css
}

/**
 * Apply display-only theme rules (used on the bigscreen). `colors` may be null to use
 * the default light/dark palettes so the mode switch stays meaningful without a theme.
 * @param {{ light?: object, dark?: object }|null} colors
 */
function resolvedDisplayPalette(colors) {
  const mode = typeof document !== 'undefined' && document.documentElement.classList.contains('light')
    ? 'light'
    : 'dark'
  return { ...DISPLAY_DEFAULT_COLORS[mode], ...(colors?.[mode] || {}) }
}

export function applyDisplayTheme(colors) {
  if (!colors) {
    const css = buildDisplayCss(null)
    injectStyle(css)
    setMetaThemeColor(DISPLAY_DEFAULT_COLORS.dark.background)
    return
  }
  if (!hasColors(colors.light) && !hasColors(colors.dark)) {
    applyDisplayTheme(null)
    return
  }
  injectStyle(buildDisplayCss(colors))
  setMetaThemeColor(resolvedDisplayPalette(colors).background)
}

/**
 * @param {{ light?: object, dark?: object }|null} colors hex colour maps from the
 *   public config theme payload
 */
export function applyQueueTheme(colors) {
  if (!colors) {
    clearQueueTheme()
    return
  }
  const css = buildQueueThemeCss(colors)
  if (!css) {
    clearQueueTheme()
    return
  }
  injectStyle(css)
  const light = hasColors(colors.light) ? colors.light : null
  const dark = hasColors(colors.dark) ? colors.dark : null
  setMetaThemeColor((dark || light)?.background)
}

export function clearQueueTheme() {
  const el = document.getElementById(THEME_STYLE_ID)
  if (el) el.remove()
  if (defaultMetaThemeColor !== null) setMetaThemeColor('')
}
