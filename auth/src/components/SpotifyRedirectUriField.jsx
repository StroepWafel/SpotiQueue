import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyText, selectForManualCopy } from '@shared/clipboard.js'

/** Always-visible required Redirect URI for an OAuth app. Defaults to the Spotify copy. */
export default function SpotifyRedirectUriField({
  redirectUri,
  hint = 'Add this exact address in your Spotify Developer app settings under Redirect URIs.',
  label = 'Redirect URI',
  className = '',
  children
}) {
  const [status, setStatus] = useState('idle')
  const codeRef = useRef(null)
  const timerRef = useRef(null)
  useEffect(() => () => clearTimeout(timerRef.current), [])
  if (!redirectUri) return null

  const copied = status === 'copied'

  const copy = async () => {
    clearTimeout(timerRef.current)
    if (await copyText(redirectUri)) {
      setStatus('copied')
      timerRef.current = setTimeout(() => setStatus('idle'), 2000)
      return
    }
    setStatus('failed')
    selectForManualCopy(codeRef.current)
  }

  return (
    <div className={`rounded-lg border border-border bg-muted px-3 py-3 ${className}`}>
      <p className="text-xs font-medium text-foreground/80">Required Redirect URI</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {hint}
      </p>
      <div className="mt-2 flex items-stretch gap-2">
        <code ref={codeRef} className="block min-w-0 flex-1 select-all break-all rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-primary">
          {redirectUri}
        </code>
        <button type="button" onClick={copy} className="btn-secondary shrink-0" aria-label={`Copy ${label}`}>
          {copied ? <Check className="h-4 w-4 text-primary" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <p role="status" className={status === 'failed' ? 'mt-2 text-xs text-foreground/80' : 'sr-only'}>
        {copied ? `${label} copied.` : status === 'failed' ? 'Could not copy automatically. The address is selected so you can copy it yourself.' : ''}
      </p>
      {children}
    </div>
  )
}
