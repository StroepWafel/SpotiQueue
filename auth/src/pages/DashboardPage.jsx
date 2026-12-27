import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export default function DashboardPage() {
  const [instances, setInstances] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/platform/session', { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        if (!data.authenticated) throw new Error('Not signed in');
        setInstances(data.instances || []);
      })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p>{error}</p>;

  return (
    <div>
      <h1>Your queues</h1>
      <p><Link to="/create">Create queue</Link></p>
      {instances.map((i) => (
        <div key={i.id} className="card">
          <strong>{i.display_name}</strong> ({i.slug})
          <div>
            <a href={`/${i.slug}/admin`}>Admin</a> · <a href={`/${i.slug}`}>Guest</a>
          </div>
        </div>
      ))}
    </div>
  );
}