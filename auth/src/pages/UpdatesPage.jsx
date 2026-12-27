import { useCallback, useEffect, useState } from 'react';

const api = (path, options) =>
  fetch(`/api/platform/releases${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options
  });

export default function UpdatesPage() {
  const [status, setStatus] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [settings, setSettings] = useState({
    uiUpdateEnabled: false,
    autoUpdateEnabled: false,
    trackMainEnabled: false
  });

  const load = useCallback(async () => {
    const res = await api('/status');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not check releases');
    setStatus(data);
    setSettings(data.settings || {});
  }, []);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function acknowledge(tag) {
    setError('');
    const res = await api('/acknowledge', { method: 'POST', body: JSON.stringify({ tag }) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Acknowledge failed');
      return;
    }
    setMessage(`Marked ${tag} as read.`);
    await load();
  }

  async function saveSettings(e) {
    e.preventDefault();
    setError('');
    const res = await api('/settings', { method: 'PATCH', body: JSON.stringify(settings) });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Save failed');
      return;
    }
    setMessage('Update preferences saved.');
    await load();
  }

  async function triggerUpdate() {
    setError('');
    const res = await api('/trigger-update', { method: 'POST', body: '{}' });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Update script failed to start');
      return;
    }
    setMessage('Update script started on the host. Watch your process manager logs.');
  }

  if (!status) return <p>Checking GitHub releases…</p>;

  const pending = status.releasesSinceAcknowledged || [];

  return (
    <div className="stack">
      {message && <p>{message}</p>}
      {error && <p role="alert">{error}</p>}

      <section className="card">
        <h1>Updates</h1>
        <p>
          Running <strong>v{status.runningVersion}</strong> · watching{' '}
          <a href={`https://github.com/${status.repo}`} target="_blank" rel="noreferrer">
            {status.repo}
          </a>
        </p>
        {status.latestRelease && (
          <p>
            Latest release: <strong>{status.latestRelease.tag}</strong>
            {status.updateAvailable ? ' (newer than this host)' : ' (matches or older than this host)'}
          </p>
        )}
        {status.hasUnacknowledged && (
          <p className="updates-banner">You have unread release notes below.</p>
        )}
      </section>

      <section className="card">
        <h2>Release notes since you last acknowledged</h2>
        {pending.length === 0 ? (
          <p>No new release notes.</p>
        ) : (
          <ul className="release-list">
            {pending.map((r) => (
              <li key={r.tag}>
                <h3>
                  {r.name || r.tag}{' '}
                  {r.htmlUrl && (
                    <a href={r.htmlUrl} target="_blank" rel="noreferrer">
                      on GitHub
                    </a>
                  )}
                </h3>
                <pre className="release-body">{r.body || '(No notes)'}</pre>
                <button type="button" onClick={() => acknowledge(r.tag)}>
                  Mark {r.tag} as read
                </button>
              </li>
            ))}
          </ul>
        )}
        {status.latestRelease && (
          <button type="button" onClick={() => acknowledge(status.latestRelease.tag)}>
            Acknowledge latest ({status.latestRelease.tag})
          </button>
        )}
      </section>

      <section className="card">
        <h2>Host update options</h2>
        <p>
          Manual steps live in <code>oss-migration/UPDATING.md</code> in the repo. Optional automation
          needs <code>OSS_UPDATE_SCRIPT</code> on the server.
        </p>
        {!status.updateScriptConfigured && (
          <p>UI trigger is unavailable until OSS_UPDATE_SCRIPT is set on this host.</p>
        )}
        <form onSubmit={saveSettings}>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.uiUpdateEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, uiUpdateEnabled: e.target.checked }))}
            />
            Show update button in this panel
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.autoUpdateEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, autoUpdateEnabled: e.target.checked }))}
            />
            Auto-run update script on webhook (lab hosts)
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.trackMainEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, trackMainEnabled: e.target.checked }))}
            />
            Track main branch via GitHub webhook
          </label>
          <button type="submit">Save update preferences</button>
        </form>
        <button type="button" disabled={!status.updateScriptConfigured || !settings.uiUpdateEnabled} onClick={triggerUpdate}>
          Run update script
        </button>
      </section>
    </div>
  );
}