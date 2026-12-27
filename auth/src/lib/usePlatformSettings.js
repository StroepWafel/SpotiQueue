import { useCallback, useEffect, useMemo, useState } from 'react'
import api, { apiError, apiField } from './api'
import { useSession } from './session'
import { useFieldErrors } from '@/components/Field'

const isSecret = (settings, key) => Object.prototype.hasOwnProperty.call(settings, `${key}_configured`)
const savedValue = (settings, key) => (settings[`${key}_stored`] === false ? '' : settings[key] || '')
const draftValue = (settings, key) => (isSecret(settings, key) ? '' : savedValue(settings, key))

/** Load and save a subset of platform settings. Secret inputs stay blank unless replaced. */
export default function usePlatformSettings(keys) {
  const { refreshConfig } = useSession()
  const [saved, setSaved] = useState(null)
  const [runtime, setRuntime] = useState(null)
  const [draft, setDraft] = useState({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const fields = useFieldErrors()
  const keyList = keys.join(',')

  const load = useCallback(async (keep = {}) => {
    try {
      const { data } = await api.get('/api/platform/account/settings/platform')
      const settings = data.settings || {}
      setSaved(settings)
      setRuntime(data.runtime || null)
      setDraft(Object.fromEntries(keyList.split(',').map((k) => [k, k in keep ? keep[k] : draftValue(settings, k)])))
    } catch (err) {
      setError(apiError(err, 'Could not load settings.'))
    }
  }, [keyList])

  useEffect(() => { load() }, [load])

  const changes = useMemo(() => {
    if (!saved) return {}
    const out = {}
    for (const [k, v] of Object.entries(draft)) {
      if (isSecret(saved, k) ? v !== '' : v !== savedValue(saved, k)) out[k] = v
    }
    return out
  }, [draft, saved])

  const save = async (patch = changes) => {
    setError('')
    setMessage('')
    fields.reset()
    setSaving(true)
    try {
      await api.patch('/api/platform/account/settings/platform', patch)
      await load(Object.fromEntries(Object.entries(changes).filter(([k]) => !(k in patch))))
      refreshConfig()
      setMessage('Settings saved.')
    } catch (err) {
      const msg = apiError(err, 'Could not save settings.')
      const field = apiField(err)
      if (field) fields.fail({ [field]: msg })
      else setError(msg)
    } finally {
      setSaving(false)
    }
  }

  const discard = () => {
    setDraft(Object.fromEntries(keyList.split(',').map((k) => [k, draftValue(saved, k)])))
    fields.reset()
    setError('')
  }

  const field = (key) => {
    const secret = saved && isSecret(saved, key)
    return {
      value: draft[key] ?? '',
      onChange: (e) => {
        const value = e.target.value
        setDraft((d) => ({ ...d, [key]: value }))
        setMessage('')
        fields.clear(key)
      },
      error: fields.errors[key],
      attempt: fields.attempt,
      autoComplete: secret ? 'new-password' : 'off',
      spellCheck: false,
      ...(secret ? { type: 'password', placeholder: saved[`${key}_stored`] ? 'Saved. Type to replace.' : saved[`${key}_configured`] ? 'Set in .env. Type to override.' : '' } : {})
    }
  }

  return {
    ready: !!saved,
    saved: saved || {},
    runtime,
    draft,
    dirty: Object.keys(changes).length > 0,
    changeCount: Object.keys(changes).length,
    saving,
    error,
    message,
    save,
    discard,
    field
  }
}
