import { useState } from 'react'
import axios from '@/lib/api'

export default function GuestLocalAuth({ onSuccess }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setError('')
    const path = mode === 'login' ? '/api/guest-local-auth/login' : '/api/guest-local-auth/register'
    try {
      const res = await axios.post(path, { username, password })
      onSuccess?.(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Authentication failed')
    }
  }

  return (
    <div className="w-full max-w-md rounded-xl border bg-card p-6 sm:p-8 shadow">
      <h1 className="text-xl sm:text-2xl font-bold mb-2">Guest sign-in</h1>
      <p className="text-muted-foreground mb-6 text-sm">Use a local username and password for this queue.</p>
      {error && <p className="text-sm text-destructive mb-3" role="alert">{error}</p>}
      <form onSubmit={submit} className="space-y-3">
        <input
          className="flex h-12 w-full rounded-md border border-input bg-transparent px-3 text-base"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Username"
          autoComplete="username"
          required
        />
        <input
          type="password"
          className="flex h-12 w-full rounded-md border border-input bg-transparent px-3 text-base"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
        />
        <button type="submit" className="w-full rounded-md bg-primary px-4 py-3 min-h-[44px] text-sm font-medium text-primary-foreground">
          {mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <button
        type="button"
        className="mt-4 text-sm text-muted-foreground underline"
        onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
      >
        {mode === 'login' ? 'Need an account? Register' : 'Already have an account? Sign in'}
      </button>
    </div>
  )
}