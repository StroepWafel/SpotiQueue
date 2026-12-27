export function resolveEffectiveTheme(theme) {
  if (theme === 'light' || theme === 'dark') return theme
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyAccountThemeToDocument(theme, compactMode, { transition = true } = {}) {
  if (typeof document === 'undefined') return resolveEffectiveTheme(theme)
  const root = document.documentElement
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const useTransition = transition && !reducedMotion

  if (useTransition) {
    root.classList.add('theme-transition')
  }

  root.classList.remove('light', 'dark')
  root.classList.add(resolveEffectiveTheme(theme))

  if (compactMode) root.classList.add('compact')
  else root.classList.remove('compact')

  if (useTransition) {
    window.setTimeout(() => root.classList.remove('theme-transition'), 400)
  }

  return resolveEffectiveTheme(theme)
}