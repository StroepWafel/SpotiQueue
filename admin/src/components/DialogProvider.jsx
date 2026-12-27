import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './ui/button'
import { Input } from './ui/input'

const DialogContext = createContext(null)

export function useDialog() {
  return useContext(DialogContext)
}

function Dialog({ request, onDone }) {
  const titleId = useId()
  const bodyId = useId()
  const inputId = useId()
  const panelRef = useRef(null)
  const [typed, setTyped] = useState('')
  const { title, body, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, alertOnly = false, requireText } = request
  const blocked = !!requireText && typed.trim() !== requireText

  useEffect(() => {
    const previous = document.activeElement
    panelRef.current?.querySelector('input, button')?.focus()
    return () => previous?.focus?.()
  }, [])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onDone(false)
      if (e.key !== 'Tab') return
      const items = [...(panelRef.current?.querySelectorAll('input, button:not(:disabled)') || [])]
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDone])

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role={alertOnly ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
    >
      <div className="absolute inset-0 bg-black/60" aria-hidden onClick={() => onDone(false)} />
      <form
        ref={panelRef}
        onSubmit={(e) => { e.preventDefault(); if (!blocked) onDone(true) }}
        className="dialog-enter relative w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl dark:bg-card dark:shadow-none"
      >
        <h2 id={titleId} className="font-display text-lg font-semibold text-foreground">{title}</h2>
        {body ? <p id={bodyId} className="mt-2 break-words text-sm text-muted-foreground">{body}</p> : null}
        {requireText ? (
          <div className="mt-4">
            <label htmlFor={inputId} className="mb-2 block text-sm font-medium">Type {requireText} to continue</label>
            <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {!alertOnly && (
            <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => onDone(false)}>
              {cancelLabel}
            </Button>
          )}
          <Button type="submit" variant={danger ? 'destructive' : 'default'} disabled={blocked} className="h-11 sm:h-9">
            {alertOnly ? 'OK' : confirmLabel}
          </Button>
        </div>
      </form>
    </div>,
    document.body
  )
}

/** In-app replacements for window.confirm and window.alert. */
export function DialogProvider({ children }) {
  const [request, setRequest] = useState(null)
  const active = useRef(null)

  const open = useCallback((options) => new Promise((resolve) => {
    active.current?.resolve(false)
    active.current = { ...options, id: Date.now() + Math.random(), resolve }
    setRequest(active.current)
  }), [])

  const done = useCallback((result) => {
    active.current?.resolve(result)
    active.current = null
    setRequest(null)
  }, [])

  const api = useMemo(() => ({
    confirm: (options) => open(options),
    alert: (title, body) => open({ title, body, alertOnly: true })
  }), [open])

  return (
    <DialogContext.Provider value={api}>
      {children}
      {request ? <Dialog key={request.id} request={request} onDone={done} /> : null}
    </DialogContext.Provider>
  )
}
