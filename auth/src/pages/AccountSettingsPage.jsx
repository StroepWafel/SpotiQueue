import { useEffect, useState } from 'react';

const api = (path, options) =>
  fetch(`/api/platform/account${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options
  });

export default function AccountSettingsPage() {
  const [settings, setSettings] = useState({});
  const [spotify, setSpotify] = useState(null);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [envJson, setEnvJson] = useState('{}');
  const [passwordCurrent, setPasswordCurrent] = useState('');
  const [passwordNew, setPasswordNew] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sessions, setSessions] = useState([]);

  async function loadSessions() {
    const res = await fetch('/api/platform/sessions', { credentials: 'include' });
    const data = await res.json();
    setSessions(data.sessions || []);
  }

  async function load() {
    const [sRes, spRes, envRes] = await Promise.all([
      api('/settings/platform'),
      api('/spotify/credentials'),
      api('/env')
    ]);
    const sData = await sRes.json();
    const spData = await spRes.json();
    const envData = await envRes.json();
    setSettings(sData.settings || {});
    setSpotify(spData);
    setEnvJson(envData.custom_env_json || '{}');
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
    loadSessions().catch(() => {});
  }, []);

  async function savePlatformPatch(patch) {
    setError('');
    setMessage('');
    const cleaned = {};
    for (const [key, value] of Object.entries(patch)) {
      if (key.endsWith('_configured')) continue;
      if (value === '********') continue;
      cleaned[key] = value;
    }
    const res = await api('/settings/platform', { method: 'PATCH', body: JSON.stringify(cleaned) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Save failed');
      return;
    }
    setMessage('Saved platform settings.');
    await load();
  }

  async function saveSpotify(e) {
    e.preventDefault();
    setError('');
    const res = await api('/spotify/credentials', {
      method: 'PUT',
      body: JSON.stringify({ clientId, clientSecret })
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Save failed');
      return;
    }
    setClientSecret('');
    setMessage('Spotify app credentials saved.');
    await load();
  }

  async function saveEnv(e) {
    e.preventDefault();
    setError('');
    const res = await api('/env', { method: 'PUT', body: JSON.stringify({ custom_env_json: envJson }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Save failed');
      return;
    }
    setMessage('Environment JSON saved.');
  }

  async function changePassword(e) {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/platform/password/change', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: passwordCurrent, newPassword: passwordNew })
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Password change failed');
      return;
    }
    setPasswordCurrent('');
    setPasswordNew('');
    setMessage('Password updated.');
  }

  if (!spotify) return <p>Loading…</p>;

  return (
    <div className="stack">
      {message && <p>{message}</p>}
      {error && <p role="alert">{error}</p>}

      <section className="card">
        <h1>Platform OAuth and email</h1>
        <p>Stored in Postgres platform_settings (SMTP, Google/GitHub login apps).</p>
        <label>
          Google client ID
          <input
            value={settings.google_client_id || ''}
            onChange={(e) => setSettings((s) => ({ ...s, google_client_id: e.target.value }))}
          />
        </label>
        <label>
          Google client secret
          <input
            type="password"
            placeholder={settings.google_client_secret_configured ? '(set)' : ''}
            onChange={(e) => setSettings((s) => ({ ...s, google_client_secret: e.target.value }))}
          />
        </label>
        <label>
          GitHub client ID
          <input
            value={settings.github_client_id || ''}
            onChange={(e) => setSettings((s) => ({ ...s, github_client_id: e.target.value }))}
          />
        </label>
        <label>
          GitHub client secret
          <input
            type="password"
            placeholder={settings.github_client_secret_configured ? '(set)' : ''}
            onChange={(e) => setSettings((s) => ({ ...s, github_client_secret: e.target.value }))}
          />
        </label>
        <label>
          SMTP host
          <input
            value={settings.smtp_host || ''}
            onChange={(e) => setSettings((s) => ({ ...s, smtp_host: e.target.value }))}
          />
        </label>
        <button type="button" onClick={() => savePlatformPatch(settings)}>
          Save OAuth / SMTP
        </button>
      </section>

      <section className="card">
        <h2>Spotify app (BYOK)</h2>
        <p>Redirect URI: {spotify.redirectUri}</p>
        <form onSubmit={saveSpotify}>
          <label>
            Client ID
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </label>
          <label>
            Client secret
            <input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
          </label>
          <button type="submit">Save Spotify credentials</button>
        </form>
      </section>

      <section className="card">
        <h2>Environment JSON</h2>
        <form onSubmit={saveEnv}>
          <textarea rows={8} value={envJson} onChange={(e) => setEnvJson(e.target.value)} />
          <button type="submit">Save env</button>
        </form>
      </section>

      <section className="card">
        <h2>Sessions</h2>
        <p>Active sign-ins for your host account. Revoke any you do not recognize.</p>
        <ul>
          {sessions.map((s) => (
            <li key={s.sid} style={{ marginBottom: '0.75rem' }}>
              <strong>{s.current ? 'This device' : 'Other device'}</strong>
              {' · '}
              {s.userAgent || 'Unknown browser'}
              {!s.current && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="linkish"
                    onClick={async () => {
                      await fetch(`/api/platform/sessions/${encodeURIComponent(s.sid)}`, {
                        method: 'DELETE',
                        credentials: 'include'
                      });
                      await loadSessions();
                    }}
                  >
                    Revoke
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={async () => {
            await fetch('/api/platform/sessions/revoke-others', { method: 'POST', credentials: 'include' });
            await loadSessions();
            setMessage('Other sessions revoked.');
          }}
        >
          Sign out other devices
        </button>
      </section>

      <section className="card">
        <h2>Password</h2>
        <form onSubmit={changePassword}>
          <label>
            Current password
            <input type="password" value={passwordCurrent} onChange={(e) => setPasswordCurrent(e.target.value)} />
          </label>
          <label>
            New password
            <input type="password" value={passwordNew} onChange={(e) => setPasswordNew(e.target.value)} required />
          </label>
          <button type="submit">Change password</button>
        </form>
      </section>
    </div>
  );
}