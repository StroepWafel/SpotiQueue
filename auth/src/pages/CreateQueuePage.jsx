import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function CreateQueuePage() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/platform/instances', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, displayName })
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Create failed');
      return;
    }
    navigate('/dashboard');
  }

  return (
    <div className="card">
      <h1>Create queue</h1>
      <p>Pick the URL id guests will use: /{slug || 'your-id'}</p>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={submit}>
        <label>
          Queue URL id
          <input value={slug} onChange={(e) => setSlug(e.target.value)} pattern="[a-z0-9-]{3,32}" required />
        </label>
        <label>
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <button type="submit">Create</button>
      </form>
    </div>
  );
}