import { useState } from 'react'
import axios from '@/lib/api'

export default function GuestLocalAuth({ onSuccess }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    const path = mode === 'login' ? '/api/guest-local-auth/login' : '/api/guest-local-auth/register'
    try {
      const res = await axios.post(path, { username, password })
      onSuccess?.(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="guest-gate-card panel-enter">
      <h1 className="mb-2 font-display text-xl font-bold sm:text-2xl">Guest sign-in</h1>
      <p className="mb-6 text-sm text-muted-foreground">Use a local username and password for this queue.</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="guest-username" className="mb-2 block text-sm font-medium">Username</label>
          <input
            id="guest-username"
            className="guest-input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
          />
        </div>
        <div>
          <label htmlFor="guest-password" className="mb-2 block text-sm font-medium">Password</label>
          <input
            id="guest-password"
            type="password"
            className={error ? 'guest-input field-shake' : 'guest-input'}
            aria-invalid={!!error}
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError('') }}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
          />
        </div>
        {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
        <button type="submit" disabled={busy} className="guest-primary">
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <button
        type="button"
        className="mt-4 min-h-[44px] text-sm text-primary underline-offset-2 hover:underline sm:min-h-0"
        onClick={() => {
          setError('')
          setMode(mode === 'login' ? 'register' : 'login')
        }}
      >
        {mode === 'login' ? 'Need an account? Register' : 'Already have an account? Sign in'}
      </button>
    </div>
  )
}
