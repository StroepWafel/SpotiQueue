import { useTheme } from './theme-provider'
import { Sun, Moon, Monitor, Minimize2 } from 'lucide-react'

export function ThemeToggle() {
  const { theme, compactMode, setTheme, setCompactMode } = useTheme()

  const cycle = () => {
    if (theme === 'light') setTheme('dark')
    else if (theme === 'dark') setTheme('system')
    else setTheme('light')
  }

  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => setCompactMode(!compactMode)}
        className="inline-flex items-center justify-center rounded-lg p-2 min-h-[44px] min-w-[44px] text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors touch-manipulation"
        title={compactMode ? 'Comfortable spacing' : 'Compact spacing'}
        aria-pressed={compactMode}
      >
        <Minimize2 className={`h-5 w-5 ${compactMode ? 'text-primary' : ''}`} />
      </button>
      <button
        type="button"
        onClick={cycle}
        className="inline-flex items-center justify-center rounded-lg p-2 min-h-[44px] min-w-[44px] text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors touch-manipulation -mr-1"
        title={`Theme: ${theme}`}
      >
        {theme === 'light' && <Sun className="h-5 w-5" />}
        {theme === 'dark' && <Moon className="h-5 w-5" />}
        {theme === 'system' && <Monitor className="h-5 w-5" />}
      </button>
    </div>
  )
}