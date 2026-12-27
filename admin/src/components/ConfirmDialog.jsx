import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './ui/button'
import { Input } from './ui/input'

export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  confirmText = '',
  confirmTextLabel = '',
  shiftHint = false,
  onConfirm,
  onClose,
  children
}) {
  const titleId = useId()
  const bodyId = useId()
  const inputId = useId()
  const panelRef = useRef(null)
  const [typed, setTyped] = useState('')

  useEffect(() => {
    if (!open) {
      setTyped('')
      return undefined
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, busy, onClose])

  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    panelRef.current?.querySelector('input, button:not(:disabled)')?.focus()
    const onTab = (e) => {
      if (e.key !== 'Tab') return
      const items = [...(panelRef.current?.querySelectorAll('input:not(:disabled), button:not(:disabled), a[href]') || [])]
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (!panelRef.current.contains(document.activeElement)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onTab)
    return () => {
      window.removeEventListener('keydown', onTab)
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null

  const needsMatch = !!confirmText
  const confirmReady = !needsMatch || typed.trim().toLowerCase() === confirmText.trim().toLowerCase()

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
    >
      <div className="absolute inset-0 bg-black/60" aria-hidden onClick={() => !busy && onClose()} />
      <div ref={panelRef} className="dialog-enter relative w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl dark:bg-card dark:shadow-none">
        <h2 id={titleId} className="font-display text-lg font-semibold text-foreground">
          {title}
        </h2>
        {body ? <p id={bodyId} className="mt-2 break-words text-sm text-muted-foreground">{body}</p> : null}
        {children}
        {shiftHint ? (
          <p className="mt-2 text-xs text-muted-foreground/80">
            Hold <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px] text-foreground">Shift</kbd> while clicking to skip this confirmation next time.
          </p>
        ) : null}
        {needsMatch ? (
          <div className="mt-4 space-y-2">
            <label htmlFor={inputId} className="block text-xs text-muted-foreground">
              {confirmTextLabel || (
                <>
                  Type <span className="font-mono text-foreground">{confirmText}</span> to confirm
                </>
              )}
            </label>
            <Input
              id={inputId}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              disabled={busy}
            />
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={danger ? 'destructive' : 'default'}
            disabled={busy || !confirmReady}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
