import { useState, useEffect, useCallback } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Switch } from './ui/switch'
import { cn } from '@/lib/utils'

const TAB_CONFIG = {
  allow: {
    enforceKey: 'song_whitelist_enabled',
    enforceLabel: 'Enforce whitelist',
    enforceHelp: 'When on, guest search and queueing are limited to songs on this list.',
    visibleKey: 'song_whitelist_visible',
    visibleLabel: 'Guests can view whitelist',
    visibleHelp: 'Shows whitelisted songs on the guest Songs page and queue link when visible.'
  },
  deny: {
    enforceKey: 'song_blacklist_enabled',
    enforceLabel: 'Enforce blacklist',
    enforceHelp: 'When on, banned songs cannot be queued and are hidden from guest search.',
    visibleKey: 'song_blacklist_visible',
    visibleLabel: 'Guests can view blacklist',
    visibleHelp: 'Shows banned songs on the guest Songs page and queue link when visible.'
  },
  requests: {
    enforceKey: 'song_requests_enabled',
    enforceLabel: 'Allow song requests',
    enforceHelp: 'Guests can ask to add a track to the allowlist. Approve or deny pending requests below.'
  }
}

function parseBool(value, { defaultWhenUnset = false } = {}) {
  if (value === null || value === undefined || value === '') return defaultWhenUnset
  const s = String(value).trim().toLowerCase()
  if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true
  if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false
  return defaultWhenUnset
}

function isOn(key, value) {
  if (key === 'song_blacklist_enabled') return parseBool(value, { defaultWhenUnset: true })
  if (key.endsWith('_visible')) return parseBool(value, { defaultWhenUnset: false })
  return parseBool(value, { defaultWhenUnset: false })
}

function toStored(key, on) {
  if (key === 'song_blacklist_enabled') return on ? 'true' : 'false'
  if (key.endsWith('_visible')) return on ? 'true' : 'false'
  return on ? 'true' : 'false'
}

export default function SongListTabSettings({ mode }) {
  const spec = TAB_CONFIG[mode]
  const [values, setValues] = useState({})
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { data } = await axios.get('/api/config')
      const cfg = data.config || {}
      const next = { [spec.enforceKey]: cfg[spec.enforceKey] }
      if (spec.visibleKey) next[spec.visibleKey] = cfg[spec.visibleKey]
      setValues(next)
    } catch (e) {
      setError(e.response?.data?.error || 'Could not load settings.')
    } finally {
      setLoading(false)
    }
  }, [mode])

  useEffect(() => {
    load()
  }, [load])

  const setKey = async (key, on) => {
    setBusyKey(key)
    setError(null)
    const prev = values[key]
    setValues((v) => ({ ...v, [key]: toStored(key, on) }))
    try {
      await axios.put('/api/config', { [key]: toStored(key, on) })
    } catch (e) {
      setValues((v) => ({ ...v, [key]: prev }))
      setError(e.response?.data?.error || 'Could not save setting.')
    } finally {
      setBusyKey(null)
    }
  }

  if (!spec) return null

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        {error ? (
          <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <SettingRow
          label={spec.enforceLabel}
          help={spec.enforceHelp}
          loading={loading}
          disabled={busyKey === spec.enforceKey}
          checked={!loading && isOn(spec.enforceKey, values[spec.enforceKey])}
          onCheckedChange={(v) => setKey(spec.enforceKey, v)}
        />
        {spec.visibleKey ? (
          <SettingRow
            label={spec.visibleLabel}
            help={spec.visibleHelp}
            loading={loading}
            disabled={busyKey === spec.visibleKey}
            checked={!loading && isOn(spec.visibleKey, values[spec.visibleKey])}
            onCheckedChange={(v) => setKey(spec.visibleKey, v)}
          />
        ) : null}
      </CardContent>
    </Card>
  )
}

function SettingRow({ label, help, loading, disabled, checked, onCheckedChange }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>
      </div>
      <Switch
        className={cn('shrink-0', loading && 'opacity-50')}
        disabled={loading || disabled}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
      />
    </div>
  )
}
