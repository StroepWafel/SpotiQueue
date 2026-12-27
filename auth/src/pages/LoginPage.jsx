import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { startAuthentication } from '@simplewebauthn/browser';

const api = (path, options) =>
  fetch(`/api/platform${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options
  });

export default function LoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [pending2fa, setPending2fa] = useState(null);
  const [forgotDelivery, setForgotDelivery] = useState(null);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [pendingWebAuthn, setPendingWebAuthn] = useState(false);

  useEffect(() => {
    api('/session')
      .then((r) => r.json())
      .then((data) => {
        if (data.authenticated) navigate('/dashboard');
        setBootstrapAvailable(!!data.bootstrapAllowed);
      })
      .catch(() => {});
  }, [navigate]);

  async function submitLogin(e) {
    e.preventDefault();
    setError('');
    const res = await api('/login/email', { method: 'POST', body: JSON.stringify({ email, password }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Login failed');
      return;
    }
    if (data.requiresTotp) {
      setPending2fa('totp');
      return;
    }
    if (data.requiresWebAuthn) {
      setPendingWebAuthn(true);
      return;
    }
    navigate('/dashboard');
  }

  async function submitTotp(e) {
    e.preventDefault();
    setError('');
    const res = await api('/login/totp', { method: 'POST', body: JSON.stringify({ code: totpCode }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Invalid code');
      return;
    }
    if (data.requiresWebAuthn) {
      setPendingWebAuthn(true);
      return;
    }
    navigate('/dashboard');
  }

  async function submitRegister(e) {
    e.preventDefault();
    setError('');
    const path = bootstrapAvailable ? '/bootstrap' : '/register';
    const res = await api(path, { method: 'POST', body: JSON.stringify({ email, password }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not create account');
      return;
    }
    if (data.requiresTotp || data.requiresWebAuthn) {
      setPending2fa('totp');
      return;
    }
    navigate('/dashboard');
  }

  async function submitWebAuthn() {
    setError('');
    try {
      const optRes = await api('/login/webauthn/options', { method: 'POST', body: '{}' });
      const options = await optRes.json();
      if (!optRes.ok) throw new Error(options.error || 'Could not start security key flow');
      const credential = await startAuthentication(options);
      const verRes = await api('/login/webauthn/verify', {
        method: 'POST',
        body: JSON.stringify(credential)
      });
      const data = await verRes.json();
      if (!verRes.ok) throw new Error(data.error || 'Security key verification failed');
      setPendingWebAuthn(false);
      navigate('/dashboard');
    } catch (e) {
      setError(e.message || 'Security key sign-in failed');
    }
  }

  async function submitForgot(e) {
    e.preventDefault();
    setError('');
    setForgotDelivery(null);
    const res = await api('/password/forgot', { method: 'POST', body: JSON.stringify({ email }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Request failed');
      return;
    }
    setForgotDelivery(data.delivery === 'log' ? 'log' : 'email');
    setMode('reset');
  }

  async function submitReset(e) {
    e.preventDefault();
    setError('');
    const body = { email, password: newPassword };
    if (forgotDelivery === 'log') body.logCode = resetCode;
    else body.token = resetCode;
    const res = await api('/password/reset', { method: 'POST', body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Reset failed');
      return;
    }
    setMode('login');
    setForgotDelivery(null);
    setResetCode('');
    setNewPassword('');
  }

  return (
    <div className="card">
      <h1>{mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Forgot password' : mode === 'reset' ? 'Reset password' : 'Sign in'}</h1>
      {error && <p role="alert">{error}</p>}

      {pendingWebAuthn && (
        <div>
          <p>Use your security key or passkey to finish signing in.</p>
          <button type="button" onClick={submitWebAuthn}>Continue with security key</button>
        </div>
      )}

      {pending2fa === 'totp' && !pendingWebAuthn && (
        <form onSubmit={submitTotp}>
          <p>Enter the code from your authenticator app.</p>
          <label>
            Authentication code
            <input value={totpCode} onChange={(e) => setTotpCode(e.target.value)} inputMode="numeric" required />
          </label>
          <button type="submit">Continue</button>
        </form>
      )}

      {!pending2fa && !pendingWebAuthn && mode === 'login' && (
        <form onSubmit={submitLogin}>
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
      )}

      {!pending2fa && mode === 'register' && (
        <form onSubmit={submitRegister}>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <button type="submit">Create account</button>
        </form>
      )}

      {!pending2fa && mode === 'forgot' && (
        <form onSubmit={submitForgot}>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <button type="submit">Send reset instructions</button>
        </form>
      )}

      {!pending2fa && mode === 'reset' && (
        <form onSubmit={submitReset}>
          {forgotDelivery === 'log' && (
            <p>
              SMTP is not configured. The server printed a one-time six-digit code to its logs (valid for 2 minutes).
              Enter that code below.
            </p>
          )}
          <label>
            {forgotDelivery === 'log' ? 'Log code' : 'Reset token'}
            <input value={resetCode} onChange={(e) => setResetCode(e.target.value)} required />
          </label>
          <label>
            New password
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
          </label>
          <button type="submit">Update password</button>
        </form>
      )}

      {!pending2fa && (
        <p style={{ marginTop: '1rem' }}>
          {mode === 'login' && (
            <>
              <button type="button" className="linkish" onClick={() => setMode('forgot')}>
                Forgot password
              </button>
              {' · '}
              <button type="button" className="linkish" onClick={() => setMode(bootstrapAvailable ? 'register' : 'register')}>
                {bootstrapAvailable ? 'Create first account' : 'Create account'}
              </button>
            </>
          )}
          {mode !== 'login' && (
            <button type="button" className="linkish" onClick={() => setMode('login')}>
              Back to sign in
            </button>
          )}
        </p>
      )}
    </div>
  );
}