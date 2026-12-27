import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'

const PRESETS = [
  { id: 'default', label: 'SpotiQueue' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'berry', label: 'Berry' }
]

export default function QueueTheme() {
  const [preset, setPreset] = useState('default')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    axios.get('/api/config').then((res) => {
      setPreset(res.data.config?.queue_theme_preset || 'default')
    })
  }, [])

  async function save() {
    setSaving(true)
    setMessage('')
    try {
      await axios.put('/api/config/queue_theme_preset', { value: preset })
      setMessage('Queue theme saved. Guests see it on next load.')
    } catch (e) {
      setMessage(e.response?.data?.error || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <h2 className="text-lg font-semibold">Queue theme</h2>
        <p className="text-sm text-muted-foreground">Built-in palettes for guest queue and bigscreen. Account-wide UI theme is separate.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`rounded-xl border p-4 text-left transition-colors ${preset === p.id ? 'border-primary bg-primary/5' : 'hover:bg-accent'}`}
            >
              <div className="font-medium text-sm">{p.label}</div>
            </button>
          ))}
        </div>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save theme'}</Button>
        {message && <p className="text-sm text-muted-foreground">{message}</p>}
      </CardContent>
    </Card>
  )
}