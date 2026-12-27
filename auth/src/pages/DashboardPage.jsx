import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export default function DashboardPage() {
  const [instances, setInstances] = useState([]);
  const [error, setError] = useState('');
  const [releaseAlert, setReleaseAlert] = useState(false);

  const load = useCallback(() => {
    fetch('/api/platform/session', { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        if (!data.authenticated) throw new Error('Not signed in');
        setInstances(data.instances || []);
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