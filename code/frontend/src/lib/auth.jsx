// La LibrAIrie - who is signed in (owner: Faiz)
//
//   const { user, isAdmin, login, logout } = useAuth();
//
// - login() calls POST /api/auth/login { login, password } and keeps the token in sessionStorage
//   (key "token", shared with lib/graphql.js), then the user (id, username, role) comes with the answer
// - On a page reload the token is still there, so the user is loaded again from GET /api/auth/me
// - The role decides what the shell shows (e.g. the Dashboard is for "admin" only)
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from './api';
import { getToken, setToken, clearToken } from './graphql';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // "checking" while a saved token is being verified on first load, then "ready"
  const [status, setStatus] = useState(() => (getToken() ? 'checking' : 'ready'));
  // true right after the reader logs out on purpose (so protected pages send them Home, not to /login)
  const [loggedOut, setLoggedOut] = useState(false);
  // true when a request reported that the login expired (shown as a notice on /login)
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    if (!getToken()) return;
    let cancelled = false;
    apiFetch('/api/auth/me')
      .then((me) => { if (!cancelled) setUser(me); })
      .catch(() => { if (!cancelled) { clearToken(); setUser(null); } })
      .finally(() => { if (!cancelled) setStatus('ready'); });
    return () => { cancelled = true; };
  }, []);

  const login = useCallback(async (loginName, password) => {
    const result = await apiFetch('/api/auth/login', { method: 'POST', body: { login: loginName, password } });
    setToken(result.token);
    setUser(result.user);
    setLoggedOut(false);
    setSessionExpired(false);
    return result.user;
  }, []);

  const register = useCallback(async ({ username, email, password }) => {
    const result = await apiFetch('/api/auth/register', { method: 'POST', body: { username, email, password } });
    setToken(result.token);
    setUser(result.user);
    setLoggedOut(false);
    setSessionExpired(false);
    return result.user;
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setLoggedOut(true);
    setSessionExpired(false);
  }, []);

  /** Called when a request reports that the login expired (401 / UNAUTHENTICATED). */
  const expire = useCallback(() => {
    clearToken();
    setUser(null);
    setLoggedOut(false);
    setSessionExpired(true);
  }, []);

  const value = useMemo(() => ({
    user,
    status,
    loggedOut,
    sessionExpired,
    isAdmin: user?.role === 'admin',
    login,
    register,
    logout,
    expire,
  }), [user, status, loggedOut, sessionExpired, login, register, logout, expire]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
