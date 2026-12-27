import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Input } from './ui/input'
import PageHeader from './PageHeader'

const KINDS = [
  { value: 'fingerprint', label: 'Fingerprint ID' },
  { value: 'guest_username', label: 'Guest username' },
  { value: 'github_id', label: 'GitHub ID' },
  { value: 'google_id', label: 'Google ID' },
  { value: 'email', label: 'Email' }
]

export default function GuestAllowlist() {
  const [entries, setEntries] = useState([])
  const [kind, setKind] = useState('guest_username')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const res = await axios.get('/api/admin/guest-allowlist')
    setEntries(res.data.entries || [])
  }

  useEffect(() => { load().catch(console.error) }, [])

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      await load()
    } catch (e) {
      setError(e.response?.data?.error || 'Could not update the allowlist.')
    } finally {
      setBusy(false)
    }
  }

  function addEntry(e) {
    e.preventDefault()
    run(async () => {
      await axios.post('/api/admin/guest-allowlist', { kind, value, note: note || undefined })
      setValue('')
      setNote('')
    })
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Guest allowlist" description="Invite-only mode uses these entries. Turn it on in Configuration." />
      {error && <p className="admin-error" role="alert">{error}</p>}
      <Card>
        <CardContent className="space-y-4 pt-6">
          <form onSubmit={addEntry} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div>
              <label htmlFor="allow-kind" className="mb-1.5 block text-sm font-medium">Type</label>
              <select id="allow-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="admin-select sm:w-auto">
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </div>
            <div className="min-w-[12rem] flex-1">
              <label htmlFor="allow-value" className="mb-1.5 block text-sm font-medium">Value</label>
              <Input id="allow-value" value={value} onChange={(e) => setValue(e.target.value)} required />
            </div>
            <div className="min-w-[12rem] flex-1">
              <label htmlFor="allow-note" className="mb-1.5 block text-sm font-medium">Note (optional)</label>
              <Input id="allow-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy}>Add guest</Button>
          </form>
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No guests on the allowlist yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border border-border">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 px-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="break-all font-medium">{entry.value}</p>
                    <p className="text-xs text-muted-foreground">{KINDS.find((k) => k.value === entry.kind)?.label || entry.kind}</p>
                    {entry.note && <p className="mt-1 break-words text-xs text-muted-foreground">{entry.note}</p>}
                  </div>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => axios.delete(`/api/admin/guest-allowlist/${entry.id}`))}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
