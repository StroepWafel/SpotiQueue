import { Routes, Route, Link, Navigate } from 'react-router-dom';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import CreateQueuePage from './pages/CreateQueuePage.jsx';
import AccountSettingsPage from './pages/AccountSettingsPage.jsx';

export default function App() {
  return (
    <div className="app-shell">
      <header>
        <Link to="/dashboard">SpotiQueue</Link>
        <nav>
          <Link to="/dashboard">Queues</Link>
          <Link to="/settings">Settings</Link>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/create" element={<CreateQueuePage />} />
          <Route path="/settings" element={<AccountSettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}