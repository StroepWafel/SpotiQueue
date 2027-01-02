import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { MoreVertical, Loader2 } from 'lucide-react'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'

const MENU_MIN_WIDTH = 192
const VIEWPORT_PAD = 8

export default function RowActionsMenu({
  label = 'Row actions',
  busy = false,
  align = 'right',
  children
}) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 })

  const updateMenuPosition = useCallback(() => {
    const btn = buttonRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const menuEl = menuRef.current
    const menuWidth = Math.max(menuEl?.offsetWidth || MENU_MIN_WIDTH, MENU_MIN_WIDTH)
    const menuHeight = menuEl?.offsetHeight || 0
    const gap = 4

    let left = align === 'right' ? rect.right - menuWidth : rect.left
    left = Math.max(VIEWPORT_PAD, Math.min(left, window.innerWidth - menuWidth - VIEWPORT_PAD))

    let top = rect.bottom + gap
    if (menuHeight > 0 && top + menuHeight > window.innerHeight - VIEWPORT_PAD) {
      const above = rect.top - menuHeight - gap
      if (above >= VIEWPORT_PAD) top = above
    }

    setMenuPos({ top, left })
  }, [align])

  useEffect(() => {
    if (!open) return undefined
    updateMenuPosition()
    const onScrollOrResize = () => updateMenuPosition()
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [open, updateMenuPosition])

  useEffect(() => {
    if (!open) return undefined
    const id = requestAnimationFrame(() => updateMenuPosition())
    return () => cancelAnimationFrame(id)
  }, [open, children, updateMenuPosition])

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      const t = e.target
      if (buttonRef.current?.contains(t) || menuRef.current?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => setOpen(false)

  const menuPanel =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, zIndex: 200 }}
            className={cn(
              'min-w-[12rem] max-w-[18rem] rounded-lg border border-border bg-card py-1 shadow-lg'
            )}
          >
            {typeof children === 'function' ? children({ close }) : children}
          </div>,
          document.body
        )
      : null

  return (
    <div className="inline-flex items-center text-left">
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        size="sm"
        className="h-9 min-w-9 px-2 sm:h-9"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreVertical className="h-4 w-4" />}
      </Button>
      {menuPanel}
    </div>
  )
}

export function RowActionsMenuItem({
  onClick,
  disabled,
  destructive,
  children,
  close
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      className={cn(
        'flex w-full items-center px-3 py-2.5 text-left text-sm touch-manipulation',
        'hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
        destructive && 'text-destructive'
      )}
      onClick={(e) => {
        if (disabled) return
        onClick?.(e)
        close?.()
      }}
    >
      {children}
    </button>
  )
}
