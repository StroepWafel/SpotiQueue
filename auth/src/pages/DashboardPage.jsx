import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export default function DashboardPage() {
  const [instances, setInstances] = useState([]);
  const [defaultInstanceId, setDefaultInstanceId] = useState('');
  const [error, setError] = useState('');
  const [releaseAlert, setReleaseAlert] = useState(false);

  const load = useCallback(() => {
    return Promise.all([
      fetch('/api/platform/session', { credentials: 'include' }).then((r) => r.json()),
      fetch('/api/platform/instances/preferences/default-queue', { credentials: 'include' }).then((r) =>
        r.ok ? r.json() : { defaultInstanceId: null }
      )
    ])
      .then(([data, prefs]) => {
        if (!data.authenticated) throw new Error('Not signed in');
        setInstances(data.instances || []);
        setDefaultInstanceId(prefs.defaultInstanceId || '');
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetch('/api/platform/releases/status', { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => setReleaseAlert(!!data.hasUnacknowledged))
      .catch(() => {});
  }, []);

  async function rename(slug, currentName) {
    const displayName = window.prompt('New display name', currentName);
    if (!displayName) return;
    const res = await fetch(`/api/platform/instances/${slug}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName })
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || 'Rename failed');
      return;
    }
    load();
  }

  async function saveDefaultQueue(instanceId) {
    setError('');
    const res = await fetch('/api/platform/instances/preferences/default-queue', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instanceId: instanceId || null })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Could not save default queue');
      return;
    }
    setDefaultInstanceId(data.defaultInstanceId || '');
  }

  async function remove(slug) {
  const confirmSlug = window.prompt(`Type ${slug} to delete this queue`);
    if (confirmSlug !== slug) return;
    const res = await fetch(`/api/platform/instances/${slug}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmSlug })
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || 'Delete failed');
      return;
    }
    load();
  }

  if (error) return <p>{error}</p>;

  return (
    <div>
      <h1>Your queues</h1>
      {releaseAlert && (
        <p className="updates-banner">
          New GitHub release notes are waiting.{' '}
          <Link to="/updates">Open updates</Link>
        </p>
      )}
      <p>
        <Link to="/create">Create queue</Link>
      </p>
      {instances.length > 0 && (
        <div className="card">
          <strong>Default queue for site root</strong>
          <p className="muted">
            Visitors who open <code>/</code> are redirected to this queue (or the oldest queue if none is
            chosen).
          </p>
          <label htmlFor="default-queue-select">Default queue</label>
          <div>
            <select
              id="default-queue-select"
              value={defaultInstanceId}
              onChange={(e) => saveDefaultQueue(e.target.value)}
            >
              <option value="">Oldest queue (automatic)</option>
              {instances.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.display_name} ({i.slug})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {instances.map((i) => (
        <div key={i.id} className="card">
          <strong>{i.display_name}</strong> ({i.slug})
          <div>
            <a href={`/${i.slug}/admin`}>Admin</a> · <a href={`/${i.slug}`}>Guest</a>
            {' · '}
            <button type="button" className="linkish" onClick={() => rename(i.slug, i.display_name)}>
              Rename
            </button>
            {' · '}
            <button type="button" className="linkish" onClick={() => remove(i.slug)}>
              Delete
            </button>
          </div>
          {!i.spotify_connected && (
            <p>
              <button
                type="button"
                className="linkish"
                onClick={async () => {
                  const res = await fetch(`/api/platform/instances/${i.slug}/spotify/authorize`, {
                    credentials: 'include'
                  });
                  const data = await res.json();
                  if (data.authUrl) window.location.href = data.authUrl;
                  else setError(data.error || 'Could not start Spotify authorization');
                }}
              >
                Connect Spotify for this queue
              </button>
            </p>
          )}
        </div>
      ))}
    </div>
  );
}