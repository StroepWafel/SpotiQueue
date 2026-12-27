import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** Always-visible required Redirect URI for an OAuth app. Defaults to the Spotify copy. */
export default function SpotifyRedirectUriField({
  redirectUri,
  hint = 'Add this exact address in your Spotify Developer app settings under Redirect URIs.',
  label = 'Redirect URI',
  className = ''
}) {
  const [copied, setCopied] = useState(false)
  if (!redirectUri) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className={`rounded-lg border border-border bg-muted px-3 py-3 ${className}`}>
      <p className="text-xs font-medium text-foreground/80">Required Redirect URI</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {hint}
      </p>
      <div className="mt-2 flex items-stretch gap-2">
        <code className="block min-w-0 flex-1 break-all rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-primary">
          {redirectUri}
        </code>
        <button type="button" onClick={copy} className="btn-secondary shrink-0" aria-label={`Copy ${label}`}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  )
}
