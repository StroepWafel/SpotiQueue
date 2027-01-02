import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Github } from 'lucide-react'
import { normalizeSettingsParams } from '@/lib/settingsTabs'
import { useOnReactivate } from '@/lib/useSettingsSection'
import { takeAccountData } from '@/lib/accountPrefetch'
import api, { apiError } from '@/lib/api'
import useSettingsSection from '@/lib/useSettingsSection'
import Panel, { Loading } from '@/components/Panel'
import Notice from '@/components/Notice'
import GoogleIcon from '@/components/GoogleIcon'
import ReauthForm from '@/components/ReauthForm'

const ERROR_COPY = {
  google_link_failed: 'Could not link Google. Try again.',
  google_email_unverified: 'Google did not provide a verified email.',
  google_already_linked: 'That Google account is already linked to another SpotiQueue user.',
  github_link_failed: 'Could not link GitHub. Try again.',
  github_already_linked: 'That GitHub account is already linked to another SpotiQueue user.'
}

const PROVIDERS = [
  { id: 'google', name: 'Google', other: 'github', otherName: 'GitHub', linkPath: '/api/platform/google/login?link=1', icon: <GoogleIcon className="h-5 w-5" /> },
  { id: 'github', name: 'GitHub', other: 'google', otherName: 'Google', linkPath: '/api/platform/account/github/link', icon: <Github className="h-5 w-5 text-foreground" aria-hidden /> }
]

export default function LinkedServicesPanel({ readOnly, active = true }) {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(null)
  const [unlinkTarget, setUnlinkTarget] = useState(null)
  const [error, setError] = useState(() => {
    const code = active ? params.get('error') : null
    return code ? ERROR_COPY[code] || 'Something went wrong.' : ''
  })
  const [message, setMessage] = useState(() => {
    const linked = active ? PROVIDERS.find((p) => p.id === params.get('linked')) : null
    return linked ? `${linked.name} linked.` : ''
  })
  useSettingsSection('linked-services', { active, ready: !!data })

  const load = useCallback(async () => {
    try {
      const res = await takeAccountData('linked-services')
      setData(res)
    } catch (err) {
      setError(apiError(err, 'Could not load linked services.'))
    }
  }, [])

  useEffect(() => { load() }, [load])
  useOnReactivate(active, load)

  useEffect(() => {
    if (!active || (!params.has('linked') && !params.has('error'))) return
    const next = normalizeSettingsParams(params)
    next.delete('linked')
    next.delete('error')
    setParams(next, { replace: true })
  }, [active, params, setParams])

  const startLink = async (provider) => {
    setError('')
    setMessage('')
    setBusy(provider.id)
    try {
      const { data: res } = await api.get(provider.linkPath)
      if (!res?.authUrl) throw new Error('missing authUrl')
      window.location.href = res.authUrl
    } catch (err) {
      setError(apiError(err, `Could not start linking ${provider.name}.`))
      setBusy(null)
    }
  }

  const confirmUnlink = async (provider, body) => {
    await api.delete(`/api/platform/account/${provider.id}`, { data: body })
    setUnlinkTarget(null)
    setMessage(`${provider.name} unlinked.`)
    await load()
  }

  return (
    <Panel title="Linked services" description="Link your own Google or GitHub account to sign in to SpotiQueue with it.">
      <Notice tone="success">{message}</Notice>
      <Notice>{error}</Notice>
      {!data ? (error ? null : <Loading label="Loading linked services…" />) : (
        <fieldset disabled={readOnly} className="min-w-0 space-y-3 border-0 p-0">
          {PROVIDERS.map((provider) => {
            const link = data[provider.id]
            const configured = data[`${provider.id}_oauth_configured`]
            const canUnlink = data.has_password || !!data[provider.other]?.linked
            return (
              <section key={provider.id} id={`linked-services-${provider.id}`} className="scroll-mt-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
                      {provider.icon}
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-medium text-foreground">{provider.name}</h2>
                      {link.linked ? (
                        <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                          {link.avatar ? (
                            <img src={link.avatar} alt="" className="h-5 w-5 shrink-0 rounded-full bg-muted object-cover" referrerPolicy="no-referrer" />
                          ) : null}
                          <span className="truncate">{link.username || 'Linked'}</span>
                        </div>
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground">Not linked</p>
                      )}
                    </div>
                  </div>
                  {link.linked ? (
                    <button
                      type="button"
                      onClick={() => { setUnlinkTarget(provider.id); setError(''); setMessage('') }}
                      disabled={!!busy || !canUnlink}
                      className="btn-secondary shrink-0"
                    >
                      Unlink
                    </button>
                  ) : (
                    <button type="button" onClick={() => startLink(provider)} disabled={!configured || !!busy} className="btn-primary shrink-0">
                      {busy === provider.id ? `Starting ${provider.name}…` : `Link ${provider.name}`}
                    </button>
                  )}
                </div>
                {!configured ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {provider.name} OAuth is not configured on this install.{' '}
                    <Link to={`/settings?p=oauth&s=${provider.id}`} replace className="link">Set up {provider.name}</Link>
                  </p>
                ) : null}
                {link.linked && !canUnlink ? (
                  <p className="mt-3 text-xs text-muted-foreground">Set a password or keep {provider.otherName} linked before unlinking {provider.name}.</p>
                ) : null}
                {unlinkTarget === provider.id ? (
                  <ReauthForm
                    className="mt-4 border-t border-border pt-4"
                    title={`Unlink ${provider.name}`}
                    hasPassword={data.has_password}
                    totpEnabled={data.totp_enabled}
                    confirmLabel="Confirm unlink"
                    busyLabel="Unlinking…"
                    fallbackError={`Could not unlink ${provider.name}.`}
                    onConfirm={(body) => confirmUnlink(provider, body)}
                    onCancel={() => setUnlinkTarget(null)}
                  />
                ) : null}
              </section>
            )
          })}
        </fieldset>
      )}
    </Panel>
  )
}
