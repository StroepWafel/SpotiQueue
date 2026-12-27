import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const api = (path, options) =>
  fetch(`/api/platform${path}`, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...options });

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    const res = await api('/login/email', { method: 'POST', body: JSON.stringify({ email, password }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Login failed');
      return;
    }
    if (data.requiresTotp || data.requiresWebAuthn) {
      setError('Complete 2FA in the API response (full UI in a later phase).');
      return;
    }
    navigate('/dashboard');
  }

  return (
    <div className="card">
      <h1>Sign in</h1>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={submit}>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <button type="submit">Sign in</button>
      </form>
    </div>
  );
}