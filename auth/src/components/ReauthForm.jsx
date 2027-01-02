import { useState } from 'react'
import { apiError, apiField } from '@/lib/api'
import Field, { useFieldErrors } from './Field'
import Notice from './Notice'

/** Ask for the account password and 2FA code before a sensitive change. */
export default function ReauthForm({
  title,
  description,
  hasPassword,
  totpEnabled,
  confirmLabel,
  busyLabel,
  fallbackError,
  onConfirm,
  onCancel,
  className = 'rounded-lg border border-border bg-muted/40 p-4'
}) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fields = useFieldErrors()

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({
      password: hasPassword && !password ? 'Enter your password.' : '',
      code: totpEnabled && !code.trim() ? 'Enter your authenticator or backup code.' : ''
    })) return
    setBusy(true)
    try {
      await onConfirm({ password: hasPassword ? password : undefined, code: totpEnabled ? code.trim() : undefined })
    } catch (err) {
      const message = apiError(err, fallbackError)
      const field = apiField(err)
      if (field) fields.fail({ [field]: message })
      else setError(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className={`space-y-3 ${className}`} noValidate>
      {title ? <h3 className="font-medium text-foreground">{title}</h3> : null}
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      <Notice>{error}</Notice>
      <div className="max-w-xl space-y-3">
        {hasPassword ? (
          <Field
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); fields.clear('password') }}
            error={fields.errors.password}
            attempt={fields.attempt}
          />
        ) : null}
        {totpEnabled ? (
          <Field
            label="Authenticator or backup code"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => { setCode(e.target.value); fields.clear('code') }}
            error={fields.errors.code}
            attempt={fields.attempt}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn-danger">{busy ? busyLabel : confirmLabel}</button>
        {onCancel ? <button type="button" onClick={onCancel} disabled={busy} className="btn-secondary">Cancel</button> : null}
      </div>
    </form>
  )
}
