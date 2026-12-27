import { useEffect, useState } from 'react'
import api, { apiError } from '@/lib/api'
import Notice from './Notice'

const ENDPOINT = '/api/platform/instances/preferences/default-queue'

export default function DefaultQueueSetting({ instances, readOnly }) {
  const [value, setValue] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.get(ENDPOINT)
      .then(({ data }) => { if (active) setValue(data.defaultInstanceId || '') })
      .catch((err) => { if (active) setError(apiError(err, 'Could not load the default queue.')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const current = instances.some((i) => i.id === value) ? value : ''

  const save = async (next) => {
    const previous = current
    setValue(next)
    setSaving(true)
    setSaved(false)
    setError('')
    try {
      const { data } = await api.put(ENDPOINT, { instanceId: next || null })
      setValue(data.defaultInstanceId || '')
      setSaved(true)
    } catch (err) {
      setValue(previous)
      setError(apiError(err, 'Could not save the default queue.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <label htmlFor="default-queue-select" className="font-display text-base font-semibold text-foreground">
            Default queue for site root
          </label>
          <p id="default-queue-help" className="mt-1 text-sm text-muted-foreground">
            Visitors who open <code className="font-mono">/</code> are sent to this queue.
          </p>
        </div>
        <div className="w-full sm:w-72 sm:shrink-0">
          <select
            id="default-queue-select"
            aria-describedby="default-queue-help"
            className="field-input"
            value={current}
            disabled={readOnly || loading || saving}
            onChange={(e) => save(e.target.value)}
          >
            <option value="">Oldest queue (automatic)</option>
            {instances.map((i) => (
              <option key={i.id} value={i.id}>
                {(i.display_name || '').trim() || i.slug} ({i.slug})
              </option>
            ))}
          </select>
          {saving || saved ? (
            <p role="status" className="mt-1.5 text-xs text-muted-foreground">{saving ? 'Saving…' : 'Saved.'}</p>
          ) : null}
        </div>
      </div>
      <Notice className="mt-4">{error}</Notice>
    </section>
  )
}
