export const THEME_TRANSITION_MS = 300

let transitionTimer = null

export function resolveEffectiveTheme(theme) {
  if (theme === 'light' || theme === 'dark') return theme
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyAccountThemeToDocument(theme, compactMode, { transition = true } = {}) {
  const next = resolveEffectiveTheme(theme)
  if (typeof document === 'undefined') return next
  const root = document.documentElement
  const current = root.classList.contains('dark') ? 'dark' : root.classList.contains('light') ? 'light' : null
  const changing = current !== null && current !== next
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (changing && transition && !reducedMotion) {
    root.classList.remove('theme-switching')
    root.classList.add('theme-transition')
    void root.offsetHeight
    window.clearTimeout(transitionTimer)
    transitionTimer = window.setTimeout(() => root.classList.remove('theme-transition'), THEME_TRANSITION_MS + 50)
  } else if (changing) {
    window.clearTimeout(transitionTimer)
    root.classList.remove('theme-transition')
    root.classList.add('theme-switching')
  }

  root.classList.remove('light', 'dark')
  root.classList.add(next)

  if (compactMode) root.classList.add('compact')
  else root.classList.remove('compact')

  if (root.classList.contains('theme-switching')) {
    void root.offsetHeight
    requestAnimationFrame(() => root.classList.remove('theme-switching'))
  }

  return next
}
