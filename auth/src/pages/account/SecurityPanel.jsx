import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { startRegistration } from '@simplewebauthn/browser'
import api, { apiError, apiField } from '@/lib/api'
import { useSession } from '@/lib/session'
import { formatDisplayDate } from '@/lib/display'
import { MIN_PASSWORD_LENGTH, confirmError, passwordError } from '@/lib/password'
import Panel from '@/components/Panel'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import ConfirmDialog from '@/components/ConfirmDialog'

function SecuritySection({ title, summary, open, onToggle, children }) {
  return (
    <details className="group overflow-hidden rounded-xl border border-border bg-card open:border-primary/25" open={open}>
      <summary
        className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-accent [&::-webkit-details-marker]:hidden"
        onClick={(e) => { e.preventDefault(); onToggle() }}
      >
        <span className="min-w-0 flex-1 text-left">
          <span className="block font-medium text-foreground">{title}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{summary}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 border-t border-border px-4 pb-4 pt-3">{children}</div>
    </details>
  )
}

function BackupCodesModal({ codes, onDone }) {
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-labelledby="backup-codes-title">
      <div className="dialog-enter max-h-[min(90dvh,40rem)] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-xl">
        <h2 id="backup-codes-title" className="font-display text-xl font-semibold text-foreground">Save your backup codes</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          These codes are shown once. Each code works one time if you lose access to your authenticator app.
        </p>
        <ul className="mt-5 grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted p-4">
          {codes.map((c) => (
            <li key={c} className="select-all break-all rounded-md bg-background/60 px-3 py-2 text-center font-mono text-sm text-foreground">{c}</li>
          ))}
        </ul>
        <button type="button" onClick={onDone} autoFocus className="btn-primary mt-6 w-full py-3 font-semibold">
          I have saved these codes
        </button>
      </div>
    </div>,
    document.body
  )
}

export default function SecurityPanel({ readOnly }) {
  const { user, refresh } = useSession()
  const hasPassword = user?.hasPassword !== false
  const totpEnabled = !!user?.totpEnabled
  const [open, setOpen] = useState('password')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const fields = useFieldErrors()

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [changeCode, setChangeCode] = useState('')
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [backupCodes, setBackupCodes] = useState(null)
  const [keys, setKeys] = useState([])
  const [keyName, setKeyName] = useState('')
  const [removeKey, setRemoveKey] = useState(null)
  const webauthnSupported = typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined'

  const loadKeys = useCallback(async () => {
    try {
      const { data } = await api.get('/api/platform/webauthn/credentials')
      setKeys(data.credentials || [])
    } catch (err) {
      setError(apiError(err, 'Could not load security keys.'))
    }
  }, [])
  useEffect(() => { loadKeys() }, [loadKeys])

  const section = (id) => ({
    open: open === id,
    onToggle: () => {
      setOpen((prev) => (prev === id ? null : id))
      setCode('')
      fields.reset()
    }
  })

  const bind = (name, value, setter) => ({
    value,
    onChange: (e) => { setter(e.target.value); fields.clear(name) },
    error: fields.errors[name],
    attempt: fields.attempt
  })

  const run = async (name, fallback, fn) => {
    setError('')
    setMessage('')
    setBusy(name)
    try {
      await fn()
    } catch (err) {
      const msg = apiError(err, fallback)
      const field = apiField(err)
      if (field) fields.fail({ [field]: msg })
      else setError(msg)
    } finally {
      setBusy(null)
    }
  }

  const changePassword = (e) => {
    e.preventDefault()
    if (fields.fail({
      currentPassword: hasPassword && !current ? 'Enter your current password.' : '',
      newPassword: passwordError(next),
      confirm: confirmError(next, confirm),
      totpCode: totpEnabled && !changeCode.trim() ? 'Enter your authenticator or backup code.' : ''
    })) return
    run('password', 'Could not change the password.', async () => {
      await api.post('/api/platform/password/change', { currentPassword: current, newPassword: next, totpCode: changeCode.trim() || undefined })
      setCurrent(''); setNext(''); setConfirm(''); setChangeCode('')
      setMessage('Password updated. Other sessions were signed out.')
      await refresh()
    })
  }

  const startTotp = () => run('totp', 'Could not start 2FA setup.', async () => {
    const { data } = await api.post('/api/platform/totp/setup', {})
    setSetup(data)
    setCode('')
  })

  const enableTotp = (e) => {
    e.preventDefault()
    if (fields.fail({ code: /^\d{6}$/.test(code.trim()) ? '' : 'Enter the 6-digit code from your app.' })) return
    run('totp', 'Could not enable 2FA.', async () => {
      try {
        const { data } = await api.post('/api/platform/totp/enable', { code: code.trim() })
        setSetup(null)
        setCode('')
        setBackupCodes(data.backupCodes || [])
        setMessage('2FA is on.')
        await refresh()
      } catch (err) {
        fields.fail({ code: apiError(err, 'Invalid code.') })
      }
    })
  }

  const disableTotp = (e) => {
    e.preventDefault()
    if (fields.fail({ code: code.trim() ? '' : 'Enter your authenticator or backup code.' })) return
    run('totp', 'Could not disable 2FA.', async () => {
      try {
        await api.post('/api/platform/totp/disable', { code: code.trim() })
        setCode('')
        setMessage('2FA is off.')
        await refresh()
      } catch (err) {
        fields.fail({ code: apiError(err, 'Invalid code.') })
      }
    })
  }

  const addKey = () => run('key', 'Could not add the security key.', async () => {
    const { data: options } = await api.post('/api/platform/webauthn/register/options', {})
    let credential
    try {
      credential = await startRegistration({ optionsJSON: options })
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Security key prompt was cancelled or timed out.' : err.message || 'Could not add the security key.')
      return
    }
    await api.post('/api/platform/webauthn/register/verify', { credential, name: keyName.trim() || undefined })
    setKeyName('')
    setMessage('Security key added.')
    await loadKeys()
  })

  const confirmRemoveKey = () => run('remove', 'Could not remove the security key.', async () => {
    try {
      await api.delete(`/api/platform/webauthn/credentials/${removeKey.id}`)
      setKeys((prev) => prev.filter((k) => k.id !== removeKey.id))
      setMessage('Security key removed.')
    } finally {
      setRemoveKey(null)
    }
  })

  return (
    <Panel title="Security" description="Password, authenticator app, and security keys for your account.">
      {backupCodes?.length ? <BackupCodesModal codes={backupCodes} onDone={() => setBackupCodes(null)} /> : null}
      <Notice>{error}</Notice>
      <Notice tone="success">{message}</Notice>
      <fieldset disabled={readOnly} className="min-w-0 space-y-3 border-0 p-0">
        <SecuritySection title="Password" summary={hasPassword ? 'Change the password you sign in with' : 'No password set'} {...section('password')}>
          <form onSubmit={changePassword} className="max-w-xl space-y-3" noValidate>
            <input type="email" autoComplete="username" value={user?.email || ''} readOnly hidden />
            {hasPassword ? <Field label="Current password" type="password" autoComplete="current-password" {...bind('currentPassword', current, setCurrent)} /> : null}
            <Field
              label={hasPassword ? 'New password' : 'Password'}
              type="password"
              autoComplete="new-password"
              hint={`At least ${MIN_PASSWORD_LENGTH} characters`}
              {...bind('newPassword', next, setNext)}
            />
            <Field label="Confirm new password" type="password" autoComplete="new-password" {...bind('confirm', confirm, setConfirm)} />
            {totpEnabled ? <Field label="Authenticator or backup code" autoComplete="one-time-code" {...bind('totpCode', changeCode, setChangeCode)} /> : null}
            <button type="submit" disabled={!!busy} className="btn-primary">
              {busy === 'password' ? 'Saving…' : hasPassword ? 'Update password' : 'Set password'}
            </button>
          </form>
        </SecuritySection>

        <SecuritySection title="Authenticator app" summary={totpEnabled ? 'On' : 'Off'} {...section('totp')}>
          <p className="text-sm text-muted-foreground">Optional codes protect your account at sign-in.</p>
          {!totpEnabled && !setup ? (
            <button type="button" onClick={startTotp} disabled={!!busy} className="btn-primary">
              {busy === 'totp' ? 'Starting…' : 'Enable 2FA'}
            </button>
          ) : null}
          {!totpEnabled && setup ? (
            <form onSubmit={enableTotp} className="max-w-xl space-y-4" noValidate>
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <div className="rounded-xl bg-white p-3">
                  <QRCodeSVG value={setup.otpauthUrl} size={168} level="M" title="Scan to add SpotiQueue to your authenticator app" />
                </div>
                <div className="min-w-0 space-y-2 text-sm text-muted-foreground">
                  <p>Scan this QR code with your authenticator app.</p>
                  <p className="text-xs">Or enter the secret manually.</p>
                  <code className="block break-all font-mono text-sm tracking-wide text-primary">{setup.secret}</code>
                </div>
              </div>
              <Field label="6-digit code from your app" inputMode="numeric" autoComplete="one-time-code" maxLength={6} {...bind('code', code, setCode)} />
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={!!busy} className="btn-primary">{busy === 'totp' ? 'Verifying…' : 'Confirm and enable'}</button>
                <button type="button" onClick={() => { setSetup(null); setCode(''); fields.reset() }} className="btn-secondary">Cancel</button>
              </div>
            </form>
          ) : null}
          {totpEnabled ? (
            <form onSubmit={disableTotp} className="max-w-xl space-y-3" noValidate>
              <Field label="Authenticator or backup code" autoComplete="one-time-code" {...bind('code', code, setCode)} />
              <button type="submit" disabled={!!busy} className="btn-danger">{busy === 'totp' ? 'Disabling…' : 'Disable 2FA'}</button>
            </form>
          ) : null}
        </SecuritySection>

        <SecuritySection title="Security keys" summary={keys.length ? `${keys.length} registered` : 'None registered'} {...section('keys')}>
          <p className="text-sm text-muted-foreground">
            Hardware keys or device passkeys. At sign-in they are required after your password.
          </p>
          {!webauthnSupported ? (
            <p className="text-sm text-amber-700 dark:text-amber-200/90">Security keys need HTTPS or localhost in a current browser.</p>
          ) : null}
          {keys.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {keys.map((key) => (
                <li key={key.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{key.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Added {formatDisplayDate(key.created_at)}
                      {key.last_used_at ? ` · Last used ${formatDisplayDate(key.last_used_at)}` : ''}
                    </p>
                  </div>
                  <button type="button" onClick={() => setRemoveKey(key)} className="btn-danger shrink-0">Remove</button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field className="sm:w-72" label="Key name" placeholder="Optional" value={keyName} maxLength={64} onChange={(e) => setKeyName(e.target.value)} />
            <button type="button" onClick={addKey} disabled={!!busy || !webauthnSupported} className="btn-primary sm:min-h-[46px]">
              {busy === 'key' ? 'Waiting for key…' : 'Add security key'}
            </button>
          </div>
        </SecuritySection>
      </fieldset>
      <ConfirmDialog
        open={!!removeKey}
        danger
        title="Remove this security key?"
        body={removeKey ? `${removeKey.name} will no longer be accepted at sign-in.` : ''}
        confirmLabel="Remove key"
        busy={busy === 'remove'}
        onConfirm={confirmRemoveKey}
        onClose={() => setRemoveKey(null)}
      />
    </Panel>
  )
}
