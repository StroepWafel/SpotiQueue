import { useEffect, useRef, useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { useTheme } from '@/components/theme-provider'
import { SettingsRow, SettingsSection } from '@/lib/settingsPanel'
import Panel from '@/components/Panel'
import useSettingsSection from '@/lib/useSettingsSection'
import Notice from '@/components/Notice'

const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' }
]

export default function AccessibilityPanel({ readOnly, active = true }) {
  useSettingsSection('accessibility', { active })
  const { theme, compactMode, setTheme, setCompactMode } = useTheme()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const save = async (action) => {
    setError('')
    setStatus('Saving…')
    clearTimeout(timer.current)
    const failure = await action()
    if (failure) {
      setStatus('')
      setError(failure)
      return
    }
    setStatus('Saved.')
    timer.current = setTimeout(() => setStatus(''), 2500)
  }

  return (
    <Panel title="Accessibility" description="Display preferences follow your account across devices.">
      <SettingsSection id="accessibility-display" title="Display" description="Adjust how SpotiQueue displays content.">
        <SettingsRow label="Theme" help="Applies to the dashboard, settings, and instance admin.">
          <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-lg border border-border p-0.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={theme === t.id}
                disabled={readOnly}
                onClick={() => save(() => setTheme(t.id))}
                className={`min-h-[40px] rounded-md px-2.5 text-sm font-medium sm:min-h-8 ${
                  theme === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </SettingsRow>
        <SettingsRow label="Compact mode" help="Reduce spacing to fit more on screen.">
          <Switch checked={compactMode} onCheckedChange={(v) => save(() => setCompactMode(v))} disabled={readOnly} aria-label="Compact mode" />
        </SettingsRow>
      </SettingsSection>
      {status ? <p className="text-sm text-muted-foreground" role="status">{status}</p> : null}
      <Notice>{error}</Notice>
    </Panel>
  )
}
