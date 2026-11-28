// La LibrAIrie - routes (owner: Faiz)
//
// Adding your page (docs/contracts.md section 9):
//   1. put the file in src/pages/ (plus its CSS, if any)
//   2. add ONE <Route> line below (wrap it in <RequireAuth> if it needs a signed-in reader)
// The navigation links live in components/Layout.jsx (NAV list).
import { useEffect } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import Layout from './components/Layout.jsx';
import RequireAuth from './components/RequireAuth.jsx';
import { useAuth } from './lib/auth.jsx';
import { onUnauthorized } from './lib/api';
import { onUnauthenticated } from './lib/graphql';

import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Search from './pages/Search.jsx';                    // Faiz
import MyShelves from './pages/MyShelves.jsx';              // Martha (GraphQL)
import MyShelvesRest from './pages/MyShelvesRest.jsx';      // Martha (REST comparison only)
import Recommendations from './pages/Recommendations.jsx';  // Jacob
import ReadingYear from './pages/ReadingYear.jsx';          // Jacob
import Stats from './pages/Stats.jsx';                      // Faiz
import Dashboard from './pages/Dashboard.jsx';              // Faiz (admin)
import NotFound from './pages/NotFound.jsx';

/** One place that reacts to an expired login, from REST (401) and GraphQL (UNAUTHENTICATED) alike. */
function useExpiredLoginRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const { expire } = useAuth();

  useEffect(() => {
    const toLogin = () => {
      expire();
      if (location.pathname !== '/login') {
        navigate('/login', { replace: true, state: { from: location.pathname + location.search, expired: true } });
      }
    };
    onUnauthorized(toLogin);
    onUnauthenticated(toLogin);
  }, [navigate, location, expire]);
}

export default function App() {
  useExpiredLoginRedirect();

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/search" element={<Search />} />
        <Route path="/shelves" element={<RequireAuth><MyShelves /></RequireAuth>} />
        <Route path="/shelves/rest" element={<RequireAuth><MyShelvesRest /></RequireAuth>} />
        <Route path="/recommendations" element={<RequireAuth><Recommendations /></RequireAuth>} />
        <Route path="/year" element={<RequireAuth><ReadingYear /></RequireAuth>} />
        <Route path="/stats" element={<RequireAuth><Stats /></RequireAuth>} />
        <Route path="/dashboard" element={<RequireAuth role="admin"><Dashboard /></RequireAuth>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
