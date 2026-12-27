import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import BrandMark from './BrandMark'
import { ThemeToggle } from './theme-toggle'

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

function displaySlug(slug) {
  try {
    return decodeURIComponent(slug)
  } catch {
    return slug
  }
}

function QueueMissingPage({ slug, disabled, surface }) {
  const title = disabled ? 'Queue unavailable' : 'Queue not found'
  const address = <span className="break-all font-mono text-foreground">/{displaySlug(slug)}</span>

  useEffect(() => {
    const previous = document.title
    document.title = `${title} · SpotiQueue`
    return () => {
      document.title = previous
    }
  }, [title])

  if (surface === 'bigscreen') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-ink px-6 text-center text-white">
        {!disabled && <p className="font-display text-6xl font-bold text-white/20" aria-hidden>404</p>}
        <h1 className="font-display text-2xl font-semibold">{title}</h1>
        <p className="max-w-sm text-sm text-white/55">
          {disabled ? 'The queue at ' : 'There is no queue at '}
          <span className="break-all font-mono text-white/80">/{displaySlug(slug)}</span>
          {disabled ? ' has been disabled. Ask the host for help.' : '.'}
        </p>
      </div>
    )
  }

  return (
    <div className="product-shell flex min-h-dvh flex-col overflow-x-hidden">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
        <div className="flex min-w-0 items-center gap-2">
          <BrandMark size="md" />
          <span className="truncate font-display text-sm font-semibold text-primary">SpotiQueue</span>
        </div>
        <ThemeToggle />
      </header>
      <main className="panel-enter flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        {!disabled && (
          <p className="font-display text-6xl font-bold text-muted-foreground/40" aria-hidden>404</p>
        )}
        <h1 className="font-display text-2xl font-semibold text-foreground">{title}</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          {disabled ? (
            <>The queue at {address} has been disabled. Ask the host for help.</>
          ) : (
            <>There is no queue at {address}. Check the link or ask the host for a new one.</>
          )}
        </p>
        <a
          href="/"
          className="mt-2 inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-primary underline-offset-2 hover:underline"
        >
          Back to SpotiQueue
        </a>
      </main>
    </div>
  )
}

/** Check that the queue exists before rendering any queue UI. */
export default function InstanceExistenceGate({ slug, surface = 'guest', children }) {
  const [status, setStatus] = useState(isDemoMode || !slug ? 'ok' : 'loading')

  useEffect(() => {
    if (isDemoMode || !slug) return undefined
    let cancelled = false
    axios.get('/api/config/public')
      .then(() => {
        if (!cancelled) setStatus('ok')
      })
      .catch((err) => {
        if (cancelled) return
        const res = err.response
        if (res?.status === 404) setStatus('missing')
        else if (res?.status === 403 && res.data?.adminDisabled) setStatus('disabled')
        else setStatus('ok')
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  if (status === 'loading' && surface === 'bigscreen') {
    return <div className="flex min-h-dvh items-center justify-center bg-ink text-sm text-white/50">Loading…</div>
  }

  if (status === 'loading') {
    return (
      <div className="product-shell flex min-h-dvh items-center justify-center">
        <div className="text-muted-foreground animate-pulse">Loading...</div>
      </div>
    )
  }

  if (status === 'missing' || status === 'disabled') {
    return <QueueMissingPage slug={slug} disabled={status === 'disabled'} surface={surface} />
  }

  return children
}
