// La LibrAIrie - app shell: header, navigation, footer (owner: Faiz)
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

// One entry per page. "auth" pages are shown to signed-in readers, "admin" ones to admins only.
const NAV = [
  { to: '/search', label: 'Search' },
  { to: '/shelves', label: 'My Shelves', auth: true },
  { to: '/recommendations', label: 'Recommendations', auth: true },
  { to: '/year', label: 'My Reading Year', auth: true },
  { to: '/stats', label: 'Reading Stats', auth: true },
  { to: '/dashboard', label: 'Dashboard', admin: true },
];

export function Brand({ large = false }) {
  return (
    <span className={`brand${large ? ' brand--large' : ''}`} aria-label="La LibrAIrie">
      <span aria-hidden="true">La Libr<span className="brand-ai">AI</span>rie</span>
    </span>
  );
}

export default function Layout() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  const items = NAV.filter((item) => (item.admin ? isAdmin : item.auth ? !!user : true));

  return (
    <div className="app">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="site-header-inner">
          <Link to="/" className="brand-link"><span className="brand-icon" aria-hidden="true">📖</span><Brand /></Link>

          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            Menu
          </button>

          <nav id="site-nav" className={`site-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main">
            <ul>
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="nav-account">
              {user ? (
                <>
                  <span className="nav-user" title={user.email || undefined}>
                    {user.username}{isAdmin && <span className="role-badge">admin</span>}
                  </span>
                  <button type="button" className="button button--ghost" onClick={() => { logout(); navigate('/'); }}>
                    Log out
                  </button>
                </>
              ) : (
                <NavLink to="/login" className="button button--primary">Log in</NavLink>
              )}
            </div>
          </nav>
        </div>
      </header>

      <main id="main" className="site-main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <span>La LibrAIrie · TCSS 559 · UW Tacoma</span>
        <span className="muted">Book data from Open Library</span>
      </footer>
    </div>
  );
}
