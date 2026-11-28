// La LibrAIrie - Log in / Create account (owner: Faiz)
//   POST /api/auth/login    { login, password }            login = username or email
//   POST /api/auth/register { username, email, password }  new accounts get the "user" role
// After signing in, the reader goes back to the page they asked for (or Home).
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

export default function Login() {
  const { user, login, register, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || '/';
  const expired = location.state?.expired || sessionExpired;

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [form, setForm] = useState({ login: '', username: '', email: '', password: '' });
  const [error, setError] = useState(null);   // { message, details }
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={from} replace />;

  const update = (field) => (ev) => setForm((f) => ({ ...f, [field]: ev.target.value }));

  const submit = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await login(form.login.trim(), form.password);
      else await register({ username: form.username.trim(), email: form.email.trim(), password: form.password });
      navigate(from, { replace: true });
    } catch (err) {
      setError({ message: err.message, details: err.details || [] });
    } finally {
      setBusy(false);
    }
  };

  const isLogin = mode === 'login';

  return (
    <div className="page page--narrow">
      <h1 className="page-title">{isLogin ? 'Log in' : 'Create an account'}</h1>

      {expired && isLogin && !error && (
        <div className="notice notice--info" role="status">Your session ended. Please log in again.</div>
      )}
      {error && (
        <div className="notice notice--error" role="alert">
          {error.message}
          {error.details.length > 0 && <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}

      <form className="card" onSubmit={submit} noValidate>
        {isLogin ? (
          <label className="field">
            Username or email
            <input className="input" autoComplete="username" required autoFocus
              value={form.login} onChange={update('login')} />
          </label>
        ) : (
          <>
            <label className="field">
              Username
              <input className="input" autoComplete="username" required autoFocus minLength={3} maxLength={30}
                value={form.username} onChange={update('username')} />
            </label>
            <label className="field">
              Email
              <input className="input" type="email" autoComplete="email" required
                value={form.email} onChange={update('email')} />
            </label>
          </>
        )}
        <label className="field">
          Password
          <input className="input" type="password" required minLength={isLogin ? undefined : 8}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            value={form.password} onChange={update('password')} />
        </label>
        <button type="submit" className="button button--primary" disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Please wait…' : isLogin ? 'Log in' : 'Create account'}
        </button>
      </form>

      <p className="auth-switch">
        {isLogin ? 'New here? ' : 'Already have an account? '}
        <button type="button" className="link-button"
          onClick={() => { setMode(isLogin ? 'register' : 'login'); setError(null); }}>
          {isLogin ? 'Create an account' : 'Log in'}
        </button>
      </p>

      {import.meta.env.DEV && (
        <p className="dev-hint muted">
          Local database logins: <code>reader1</code> / <code>reader1-password</code>, <code>admin</code> / <code>admin-password</code>
        </p>
      )}
    </div>
  );
}
