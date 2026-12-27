import { Sun, Moon, Monitor, Rows3, Rows2 } from 'lucide-react'
import { useTheme } from './theme-provider'

const NEXT = { light: 'dark', dark: 'system', system: 'light' }
const LABEL = { light: 'Light', dark: 'Dark', system: 'System' }
const ICON_BTN =
  'inline-flex h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground sm:h-9 sm:min-w-9 sm:p-2'

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const label = `Theme is ${LABEL[theme]}. Switch to ${LABEL[NEXT[theme]]}`
  return (
    <button type="button" onClick={() => setTheme(NEXT[theme])} className={ICON_BTN} title={label} aria-label={label}>
      {theme === 'light' && <Sun className="h-5 w-5" aria-hidden />}
      {theme === 'dark' && <Moon className="h-5 w-5" aria-hidden />}
      {theme === 'system' && <Monitor className="h-5 w-5" aria-hidden />}
    </button>
  )
}

export function CompactToggle() {
  const { compactMode, setCompactMode } = useTheme()
  return (
    <button
      type="button"
      onClick={() => setCompactMode(!compactMode)}
      className={`${ICON_BTN} ${compactMode ? 'bg-accent text-foreground' : ''}`}
      title={compactMode ? 'Turn off compact mode' : 'Turn on compact mode'}
      aria-label="Compact mode"
      aria-pressed={compactMode}
    >
      {compactMode ? <Rows3 className="h-5 w-5" aria-hidden /> : <Rows2 className="h-5 w-5" aria-hidden />}
    </button>
  )
}

export function DisplayToggles() {
  return (
    <div className="flex items-center gap-1">
      <CompactToggle />
      <ThemeToggle />
    </div>
  )
}
