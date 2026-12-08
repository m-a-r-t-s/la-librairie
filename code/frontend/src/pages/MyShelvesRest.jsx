d// La LibrAIrie - My Shelves, REST version (owner: Martha). FOR COMPARISON ONLY, not a user feature.
//
// Loads the same shelves as MyShelves.jsx, but the way the Phase II design planned it
// (Phase II design document, section 4.2): straight from the browser with REST,
//   1 request for the shelf list + 1 request per shelf (the monolith includes book details).
// The final report (section 4.2) compares the two in the Safari Web Inspector: requests, size, time.
// Read-only. To open it in the app, add one route: <Route path="/shelves/rest" element={<MyShelvesRest />} />
import { useEffect, useState } from 'react';
import { getToken } from '../lib/graphql';
import './MyShelves.css';

async function getJson(path) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

export default function MyShelvesRest() {
  const [shelves, setShelves] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const { shelves: list } = await getJson('/api/shelves');                         // 1 request
        const full = await Promise.all(list.map((s) => getJson(`/api/shelves/${s.id}`))); // 1 per shelf
        setShelves(full);
      } catch (err) { setError(err.message); }
    })();
  }, []);

  if (error) return <div className="ms-page"><p role="alert">{error}</p></div>;
  if (!shelves) return <div className="ms-page"><p className="ms-muted">Loading (REST)…</p></div>;
  return (
    <div className="ms-page">
      <h1 className="ms-title">My Shelves (REST version)</h1>
      {shelves.map((s) => (
        <section key={s.id} style={{ marginTop: 20 }}>
          <h2 className="ms-shelf-title">{s.name} <span className="ms-count">{s.entries.length}</span></h2>
          <ul className="ms-entries" style={{ marginTop: 10 }}>
            {s.entries.map((e) => (
              <li key={e.id} className="ms-entry">
                <div className="ms-entry-body">
                  <h3 className="ms-book-title">{e.book?.title}</h3>
                  <p className="ms-muted ms-book-meta">{(e.book?.authors || []).join(', ')} · {e.status}{e.rating ? ` · ${e.rating}★` : ''}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}