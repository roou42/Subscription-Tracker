import { useState } from 'react';
import Login from './pages/Login.jsx';
import Subscriptions from './pages/Subscriptions.jsx';

export default function App() {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('user') || 'null'));

  function handleLogin({ token, user }) {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
    setUser(user);
  }

  function handleLogout() {
    localStorage.clear();
    setUser(null);
  }

  if (!user) return <Login onLogin={handleLogin} />;

  return (
    <div className="app">
      <header className="topbar">
        <h1>Subscription Tracker</h1>
        <div>
          <span className="muted">Signed in as {user.name}</span>
          <button className="btn ghost" onClick={handleLogout}>Log out</button>
        </div>
      </header>
      <Subscriptions />
    </div>
  );
}
