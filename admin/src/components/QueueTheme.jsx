import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import axios from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import PageHeader from './PageHeader'
import { useTheme } from './theme-provider'

/** Mirrors the guest presets in client/src/hooks/useQueueTheme.js. */
const PRESETS = [
  { id: 'default', label: 'SpotiQueue', hue: 150, light: '141 76% 42%', dark: '141 76% 42%' },
  { id: 'sunset', label: 'Sunset', hue: 22, light: '16 85% 52%', dark: '18 90% 58%' },
  { id: 'ocean', label: 'Ocean', hue: 210, light: '210 80% 48%', dark: '208 85% 56%' },
  { id: 'berry', label: 'Berry', hue: 300, light: '305 55% 45%', dark: '310 60% 56%' }
]

function colors(p, dark) {
  return dark
    ? { bg: `hsl(${p.hue} 22% 6%)`, card: `hsl(${p.hue} 18% 9%)`, border: `hsl(${p.hue} 12% 18%)`, fg: `hsl(${p.hue} 12% 96%)`, muted: `hsl(${p.hue} 10% 64%)`, accent: `hsl(${p.dark})` }
    : { bg: `hsl(${p.hue} ${p.id === 'default' ? 14 : 30}% 97%)`, card: '#fff', border: `hsl(${p.hue} 16% 86%)`, fg: `hsl(${p.hue} 25% 8%)`, muted: `hsl(${p.hue} 12% 38%)`, accent: `hsl(${p.light})` }
}

export default function QueueTheme() {
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const [preset, setPreset] = useState('default')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    axios.get('/api/config').then((res) => {
      setPreset(res.data.config?.queue_theme_preset || 'default')
    }).catch(() => setMessage({ error: true, text: 'Could not load the current queue theme.' }))
  }, [])

  async function save() {
    setSaving(true)
    setMessage(null)
    try {
      await axios.put('/api/config/queue_theme_preset', { value: preset })
      setMessage({ text: 'Queue theme saved. Guests see it on next load.' })
    } catch (e) {
      setMessage({ error: true, text: e.response?.data?.error || 'Could not save the queue theme.' })
    } finally {
      setSaving(false)
    }
  }

  const current = PRESETS.find((p) => p.id === preset) || PRESETS[0]
  const c = colors(current, dark)

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Theme" description="Choose a built-in palette for the guest queue and display mode. Your account theme is separate." />
      <div className="grid gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <h3 className="text-lg font-semibold">Themes</h3>
            <div className="space-y-2" role="group" aria-label="Queue theme">
              {PRESETS.map((p) => {
                const s = colors(p, dark)
                const active = preset === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { setPreset(p.id); setMessage(null) }}
                    className={cn('flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors', active ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent')}
                  >
                    <span className="flex -space-x-1" aria-hidden>
                      {[s.accent, s.bg, s.border].map((color) => (
                        <span key={color} className="h-4 w-4 rounded-full border border-black/20 dark:border-white/20" style={{ backgroundColor: color }} />
                      ))}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.label}</span>
                      <span className="block text-xs text-muted-foreground">Built in</span>
                    </span>
                    {active && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
                  </button>
                )
              })}
            </div>
            <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save theme'}</Button>
            {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'admin-error' : 'text-sm text-muted-foreground'}>{message.text}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <h3 className="text-lg font-semibold">{current.label} preview</h3>
            <div className="rounded-xl border p-5" style={{ backgroundColor: c.bg, borderColor: c.border, color: c.fg }} aria-hidden>
              <div className="mx-auto max-w-md space-y-4">
                <div className="border-b pb-4" style={{ borderColor: c.border }}>
                  <p className="text-xs font-semibold" style={{ color: c.accent }}>Now playing</p>
                  <p className="mt-1 font-display text-lg font-semibold">Midnight Drive</p>
                  <p className="text-sm" style={{ color: c.muted }}>The Night Owls</p>
                </div>
                <div className="rounded-xl border p-4" style={{ backgroundColor: c.card, borderColor: c.border }}>
                  <p className="mb-2 text-sm font-medium">Search for a song</p>
                  <div className="flex gap-2">
                    <div className="h-9 min-w-0 flex-1 rounded-md border" style={{ borderColor: c.border }} />
                    <div className="flex h-9 items-center rounded-md px-4 text-sm font-medium text-white" style={{ backgroundColor: c.accent }}>Queue</div>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
