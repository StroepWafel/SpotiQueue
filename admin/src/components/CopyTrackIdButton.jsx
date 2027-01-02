import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import { copyText } from '@shared/clipboard.js'

/**
 * Copies a Spotify track ID to the clipboard. Renders nothing when id is missing.
 */
export default function CopyTrackIdButton({ trackId, compact = false, className, variant = 'outline' }) {
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const id = String(trackId ?? '').trim()
  if (!id) return null

  const onCopy = async (e) => {
    e.stopPropagation()
    e.preventDefault()
    setCopyFailed(false)
    const ok = await copyText(id)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } else {
      setCopyFailed(true)
      setTimeout(() => setCopyFailed(false), 2500)
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      className={cn(
        compact
          ? 'h-9 shrink-0 gap-1 px-2 text-xs touch-manipulation sm:h-9'
          : 'h-8 shrink-0 gap-1 px-2 text-xs touch-manipulation sm:h-8',
        className
      )}
      aria-label={copied ? 'Track ID copied' : copyFailed ? 'Copy failed' : 'Copy track ID'}
      title={copied ? 'Copied' : copyFailed ? 'Copy failed' : `Copy track ID: ${id}`}
      onClick={onCopy}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {copied ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
      <span className="text-[11px] font-medium">
        {copied ? 'Copied' : copyFailed ? 'Failed' : compact ? 'ID' : 'Copy ID'}
      </span>
    </Button>
  )
}
