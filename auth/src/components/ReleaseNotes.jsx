import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import ReleaseNoteMarkdown from './ReleaseNoteMarkdown'
import { formatDisplayDate } from '@/lib/display'
import { externalLinkProps, followsLocalLink } from '@/lib/externalLink'

const version = (tag) => `v${String(tag || '').replace(/^v/i, '')}`

function ReleaseDate({ release, className = '' }) {
  if (!release.publishedAt) return null
  return (
    <time dateTime={release.publishedAt} className={`shrink-0 whitespace-nowrap text-muted-foreground ${className}`}>
      {formatDisplayDate(release.publishedAt, { fallback: '' })}
    </time>
  )
}

function ReleaseBody({ body }) {
  if (!body) return <p className="text-sm text-muted-foreground">No notes for this release.</p>
  return <ReleaseNoteMarkdown source={body} />
}

export function ReleaseNotesList({ releases, unread = [] }) {
  if (!releases?.length) return <p className="text-sm text-muted-foreground">No release notes yet.</p>
  const unreadTags = new Set(unread.map((r) => r.tag))
  return (
    <div className="space-y-6">
      {releases.map((r) => (
        <article key={r.tag} className="rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5">
          <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <h3 className="min-w-0 break-words font-display text-base font-semibold tracking-tight text-foreground">
              {r.name || r.tag}
              {unreadTags.has(r.tag) ? <span className="ml-2 text-xs font-medium text-primary">New</span> : null}
            </h3>
            <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
              <span className="font-medium text-primary">{version(r.tag)}</span>
              <ReleaseDate release={r} />
            </div>
          </div>
          <ReleaseBody body={r.body} />
          {r.htmlUrl ? (
            <a href={r.htmlUrl} className="link mt-3 inline-block text-sm" {...externalLinkProps(r.htmlUrl)}>View on GitHub</a>
          ) : null}
        </article>
      ))}
    </div>
  )
}

export function ReleaseNotesModal({ releases, onClose }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const doneRef = useRef(null)
  const open = !!releases?.length

  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    doneRef.current?.focus()
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} role="presentation" aria-hidden />
      <div className="pointer-events-none relative z-10 flex h-full items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="release-notes-title"
          className="panel-enter pointer-events-auto flex max-h-[min(88dvh,48rem)] w-[min(44rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl sm:w-[min(48rem,calc(100vw-2rem))]"
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <h2 id="release-notes-title" className="font-display text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              A new SpotiQueue release is available
            </h2>
            <button type="button" onClick={onClose} className="shrink-0 rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
              Close
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5" onClick={(e) => { if (followsLocalLink(e)) onClose() }}>
            {releases.map((r, idx) => (
              <article key={r.tag}>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <h3 className="min-w-0 break-words font-display text-base font-semibold tracking-tight text-foreground sm:text-lg">
                    {r.name && r.name !== r.tag ? `${version(r.tag)} - ${r.name}` : version(r.tag)}
                  </h3>
                  <ReleaseDate release={r} className="text-xs sm:text-sm" />
                </div>
                <div className="mt-3">
                  <ReleaseBody body={r.body} />
                </div>
                {idx < releases.length - 1 ? <div className="mt-5 border-t border-border" /> : null}
              </article>
            ))}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-4 sm:px-6">
            <Link to="/updates" onClick={onClose} className="btn-secondary">Open updates</Link>
            <button ref={doneRef} type="button" onClick={onClose} className="btn-primary">Got it</button>
          </div>
        </div>
      </div>
    </div>
  )
}
