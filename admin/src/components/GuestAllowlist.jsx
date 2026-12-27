import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Input } from './ui/input'

const KINDS = [
  { value: 'fingerprint', label: 'Fingerprint id' },
  { value: 'guest_username', label: 'Guest username' },
  { value: 'github_id', label: 'GitHub id' },
  { value: 'google_id', label: 'Google id' },
  { value: 'email', label: 'Email' }
]

export default function GuestAllowlist() {
  const [entries, setEntries] = useState([])
  const [kind, setKind] = useState('guest_username')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')

  async function load() {
    const res = await axios.get('/api/admin/guest-allowlist')
    setEntries(res.data.entries || [])
  }

  useEffect(() => { load().catch(console.error) }, [])

  async function addEntry(e) {
    e.preventDefault()
    await axios.post('/api/admin/guest-allowlist', { kind, value, note: note || undefined })
    setValue('')
    setNote('')
    await load()
  }

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <h2 className="text-lg font-semibold">Guest allowlist</h2>
        <p className="text-sm text-muted-foreground">Invite-only mode uses entries here. Enable it in Configuration.</p>
        <form onSubmit={addEntry} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="text-sm">
            Type
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="mt-1 block h-10 w-full rounded-md border px-3">
              {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </label>
          <label className="text-sm flex-1 min-w-[12rem]">
            Value
            <Input className="mt-1" value={value} onChange={(e) => setValue(e.target.value)} required />
          </label>
          <label className="text-sm flex-1 min-w-[12rem]">
            Note
            <Input className="mt-1" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <Button type="submit">Add</Button>
        </form>
        <ul className="divide-y">
          {entries.map((entry) => (
            <li key={entry.id} className="py-2 flex justify-between gap-2 text-sm">
              <span><strong>{entry.kind}</strong> · {entry.value}{entry.note ? ` (${entry.note})` : ''}</span>
              <Button size="sm" variant="ghost" onClick={async () => {
                await axios.delete(`/api/admin/guest-allowlist/${entry.id}`)
                await load()
              }}>Remove</Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}