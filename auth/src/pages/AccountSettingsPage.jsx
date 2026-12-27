import { useEffect, useState } from 'react';

export default function AccountSettingsPage() {
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    fetch('/api/platform/account/settings/platform', { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => setSettings(data.settings || {}));
  }, []);

  if (!settings) return <p>Loading…</p>;

  return (
    <div className="card">
      <h1>Account settings</h1>
      <p>OAuth and SMTP keys are stored in platform_settings (OSS self-host).</p>
      <ul>
        {Object.entries(settings).map(([k, v]) => (
          <li key={k}>
            <code>{k}</code>: {String(v).slice(0, 40)}
          </li>
        ))}
      </ul>
    </div>
  );
}