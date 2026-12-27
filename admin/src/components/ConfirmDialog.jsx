import { useEffect, useId, useState } from 'react'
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

  if (!open) return null

  const needsMatch = !!confirmText
  const confirmReady = !needsMatch || typed.trim().toLowerCase() === confirmText.trim().toLowerCase()

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/60"
        onClick={() => !busy && onClose()}
        disabled={busy}
      />
      <div className="relative w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl">
        <h2 id={titleId} className="font-display text-lg font-semibold text-foreground">
          {title}
        </h2>
        {body ? <p className="mt-2 text-sm text-muted-foreground">{body}</p> : null}
        {children}
        {shiftHint ? (
          <p className="mt-2 text-xs text-muted-foreground/80">
            Tip: Hold <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px] text-foreground">Shift</kbd> while clicking to skip this confirmation next time.
          </p>
        ) : null}
        {needsMatch ? (
          <div className="mt-4 space-y-2">
            <label className="block text-xs text-muted-foreground">
              {confirmTextLabel || (
                <>
                  Type <span className="font-mono text-foreground">{confirmText}</span> to confirm
                </>
              )}
            </label>
            <Input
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
