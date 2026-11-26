// La LibrAIrie - route guard (owner: Faiz)
//
//   <Route path="/shelves" element={<RequireAuth><MyShelves /></RequireAuth>} />
//   <Route path="/dashboard" element={<RequireAuth role="admin"><Dashboard /></RequireAuth>} />
//
// Not signed in -> /login (and back here afterwards); just logged out -> Home.
// Signed in without the role -> a short message.
// The UI check is only for the reader's convenience: every service still checks the token and role itself.
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

export default function RequireAuth({ role, children }) {
  const { user, status, loggedOut } = useAuth();
  const location = useLocation();

  if (status === 'checking') {
    return <div className="page"><p className="muted" role="status">Checking your sign-in…</p></div>;
  }
  if (!user) {
    // After "Log out" go Home; otherwise ask for a login and come back here afterwards
    if (loggedOut) return <Navigate to="/" replace />;
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (role && user.role !== role) {
    return (
      <div className="page">
        <h1 className="page-title">Not available</h1>
        <p className="muted">This page is only for {role === 'admin' ? 'administrators' : `the “${role}” role`}.</p>
        <p><Link to="/">Back to Home</Link></p>
      </div>
    );
  }
  return children;
}
