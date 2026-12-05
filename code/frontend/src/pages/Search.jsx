// La LibrAIrie - Book Search page (owner: Faiz)
//
// Search Open Library (Catalog service), open a book's details, and add it to one of your shelves:
//   GET  /api/books/search?q=&author=&subject=&limit=   -> { count, source, results: [Book] }
//   GET  /api/books/{workId}                            -> Book + { description, authorSummary }
//   GET  /api/shelves                                   -> { shelves }      (signed in)
//   POST /api/shelves/{shelfId}/books { workId, status } -> 201             (signed in)
// The search terms live in the URL (?q=dune), so a search can be shared or reloaded.
// If Open Library is down, the Catalog answers from Google Books (source "googlebooks"): those
// results can be shown, but only the ones with a work ID can be opened or added to a shelf.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth.jsx';
import './Search.css';

const LIMIT = 20;
const STATUSES = [
  { value: 'wantToRead', label: 'Want to read' },
  { value: 'reading', label: 'Reading' },
  { value: 'read', label: 'Read' },
];
const EXAMPLES = ['Dune', 'Agatha Christie', 'Le Petit Prince', 'space opera'];

export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const author = params.get('author') || '';
  const subject = params.get('subject') || '';
  const hasQuery = Boolean(q || author || subject);

  const [form, setForm] = useState({ q, author, subject });
  const [showMore, setShowMore] = useState(Boolean(author || subject));
  const [state, setState] = useState({ status: 'idle' });   // idle | loading | done | error
  const [selected, setSelected] = useState(null);           // the book whose details are open

  // Keep the form in step with the URL (back / forward buttons)
  useEffect(() => { setForm({ q, author, subject }); }, [q, author, subject]);

  // Run the search whenever the terms in the URL change
  useEffect(() => {
    if (!hasQuery) { setState({ status: 'idle' }); return undefined; }
    const controller = new AbortController();
    const query = new URLSearchParams({ limit: String(LIMIT) });
    if (q) query.set('q', q);
    if (author) query.set('author', author);
    if (subject) query.set('subject', subject);
    setState({ status: 'loading' });
    apiFetch(`/api/books/search?${query}`, { signal: controller.signal })
      .then((data) => setState({ status: 'done', ...data }))
      .catch((err) => { if (err.name !== 'AbortError') setState({ status: 'error', error: err }); });
    return () => controller.abort();
  }, [q, author, subject, hasQuery]);

  const submit = (ev) => {
    ev.preventDefault();
    const next = {};
    for (const key of ['q', 'author', 'subject']) if (form[key].trim()) next[key] = form[key].trim();
    setSelected(null);
    setParams(next);
  };

  return (
    <div className="page srch-page">
      <h1 className="page-title">Search books</h1>

      <form className="card srch-form" onSubmit={submit} role="search">
        <label className="srch-label" htmlFor="srch-q">Title, author or keywords</label>
        <div className="srch-row">
          <input id="srch-q" className="input srch-input" type="search" autoFocus value={form.q}
            placeholder="e.g. The Hobbit" onChange={(ev) => setForm((f) => ({ ...f, q: ev.target.value }))} />
          <button type="submit" className="button button--primary"
            disabled={!form.q.trim() && !form.author.trim() && !form.subject.trim()}>Search</button>
        </div>
        <button type="button" className="link-button srch-more" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
          {showMore ? 'Fewer options' : 'Search by author or subject'}
        </button>
        {showMore && (
          <div className="srch-extra">
            <label className="field">Author
              <input className="input" value={form.author} onChange={(ev) => setForm((f) => ({ ...f, author: ev.target.value }))} />
            </label>
            <label className="field">Subject
              <input className="input" value={form.subject} placeholder="e.g. fantasy" onChange={(ev) => setForm((f) => ({ ...f, subject: ev.target.value }))} />
            </label>
          </div>
        )}
      </form>

      {state.status === 'idle' && (
        <div className="srch-hint">
          <p className="muted">Try one of these:</p>
          <div className="srch-examples">
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" className="srch-chip" onClick={() => setParams({ q: ex })}>{ex}</button>
            ))}
          </div>
        </div>
      )}

      {state.status === 'loading' && <p className="muted srch-status" role="status">Searching Open Library…</p>}

      {state.status === 'error' && (
        <div className="notice notice--error" role="alert">
          {[0, 502, 503, 504].includes(state.error.status)
            ? <>Book search isn’t available right now ({state.error.message}). Please try again in a moment.</>
            : state.error.message}
          {state.error.details?.length > 0 && <ul>{state.error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}

      {state.status === 'done' && (
        <>
          {state.source === 'googlebooks' && (
            <div className="notice notice--info" role="status">
              Open Library isn’t answering, so these results come from Google Books. Books without an Open Library ID can’t be opened or added to a shelf until it’s back.
            </div>
          )}
          <p className="muted srch-status" role="status">
            {state.count === 0 ? 'No books found. Try fewer or different words.' : `${state.count} ${state.count === 1 ? 'book' : 'books'} found`}
          </p>
          <ul className="srch-results">
            {state.results.map((book, i) => (
              <li key={book.workId || `gb-${i}`}>
                <ResultCard book={book} active={selected === book.workId} onOpen={() => setSelected(book.workId)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {selected && <BookDetails workId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function Cover({ book, size = 'm' }) {
  return (
    <div className={`srch-cover srch-cover--${size}`}>
      {book.coverUrl ? <img src={book.coverUrl} alt="" loading="lazy" /> : <span aria-hidden="true">📕</span>}
    </div>
  );
}

const byline = (book) => [book.authors?.join(', '), book.firstPublishYear].filter(Boolean).join(' · ');

function ResultCard({ book, active, onOpen }) {
  const openable = Boolean(book.workId);
  return (
    <button type="button" className={`card srch-card${active ? ' is-active' : ''}`} onClick={onOpen} disabled={!openable}
      title={openable ? undefined : 'Not available until Open Library is back'}>
      <Cover book={book} />
      <span className="srch-card-body">
        <span className="srch-card-title">{book.title}</span>
        <span className="srch-card-meta muted">{byline(book) || 'Unknown author'}</span>
        {book.pageCount && <span className="srch-card-meta muted">{book.pageCount} pages</span>}
      </span>
    </button>
  );
}

function BookDetails({ workId, onClose }) {
  const [state, setState] = useState({ status: 'loading' });
  const dialog = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    apiFetch(`/api/books/${encodeURIComponent(workId)}`, { signal: controller.signal })
      .then((book) => setState({ status: 'done', book }))
      .catch((err) => { if (err.name !== 'AbortError') setState({ status: 'error', error: err }); });
    return () => controller.abort();
  }, [workId]);

  // Close with Escape; move focus into the panel when it opens
  useEffect(() => {
    dialog.current?.focus();
    const onKey = (ev) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="srch-overlay" onClick={(ev) => { if (ev.target === ev.currentTarget) onClose(); }}>
      <section className="card srch-details" role="dialog" aria-modal="true" aria-labelledby="srch-details-title" tabIndex={-1} ref={dialog}>
        <button type="button" className="srch-close" aria-label="Close" onClick={onClose}>×</button>
        {state.status === 'loading' && <p className="muted" role="status">Loading the book…</p>}
        {state.status === 'error' && <div className="notice notice--error" role="alert">{state.error.message}</div>}
        {state.status === 'done' && <DetailsBody book={state.book} />}
      </section>
    </div>
  );
}

function DetailsBody({ book }) {
  return (
    <>
      <div className="srch-details-head">
        <Cover book={book} size="l" />
        <div>
          <h2 id="srch-details-title" className="srch-details-title">{book.title}</h2>
          <p className="muted srch-details-meta">{byline(book) || 'Unknown author'}</p>
          {book.pageCount && <p className="muted srch-details-meta">{book.pageCount} pages</p>}
          {book.subjects?.length > 0 && (
            <ul className="srch-tags">{book.subjects.slice(0, 6).map((s) => <li key={s}>{s}</li>)}</ul>
          )}
        </div>
      </div>

      <AddToShelf book={book} />

      <h3 className="srch-h3">About the book</h3>
      {book.description
        ? book.description.split(/\n{2,}/).map((p, i) => <p key={i} className="srch-desc">{p}</p>)
        : <p className="muted">No description available.</p>}

      {book.authorSummary && (
        <>
          <h3 className="srch-h3">About {book.authorSummary.name}</h3>
          <p className="srch-desc">{book.authorSummary.extract}</p>
          <p className="srch-source"><a href={book.authorSummary.wikipediaUrl} target="_blank" rel="noreferrer">Read more on Wikipedia</a></p>
        </>
      )}
      <p className="srch-source muted">
        Book data from <a href={`https://openlibrary.org/works/${book.workId}`} target="_blank" rel="noreferrer">Open Library</a>
      </p>
    </>
  );
}

function AddToShelf({ book }) {
  const { user } = useAuth();
  const [shelves, setShelves] = useState(null);
  const [shelfId, setShelfId] = useState('');
  const [status, setStatus] = useState('wantToRead');
  const [result, setResult] = useState(null);   // { ok, message }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch('/api/shelves');
      setShelves(data.shelves);
      if (data.shelves[0]) setShelfId(String(data.shelves[0].id));
    } catch (err) {
      setResult({ ok: false, message: err.message });
    }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  if (!user) {
    return <p className="srch-add muted"><Link to="/login" state={{ from: `/search${window.location.search}` }}>Log in</Link> to add this book to a shelf.</p>;
  }
  if (shelves && shelves.length === 0) {
    return <p className="srch-add muted">You don’t have a shelf yet. <Link to="/shelves">Create one</Link> to add this book.</p>;
  }

  const add = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    setResult(null);
    const shelf = shelves.find((s) => String(s.id) === shelfId);
    try {
      await apiFetch(`/api/shelves/${shelfId}/books`, { method: 'POST', body: { workId: book.workId, status } });
      setResult({ ok: true, message: `Added to “${shelf?.name}”.` });
    } catch (err) {
      setResult({
        ok: false,
        message: err.status === 409 ? `“${book.title}” is already on “${shelf?.name}”.` : err.message,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="srch-add" onSubmit={add}>
      <label className="srch-add-field">Shelf
        <select className="input" value={shelfId} onChange={(ev) => setShelfId(ev.target.value)} disabled={!shelves}>
          {(shelves || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className="srch-add-field">Status
        <select className="input" value={status} onChange={(ev) => setStatus(ev.target.value)}>
          {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </label>
      <button type="submit" className="button button--primary" disabled={!shelves || busy}>{busy ? 'Adding…' : 'Add to shelf'}</button>
      {result && (
        <p className={`srch-add-result ${result.ok ? 'is-ok' : 'is-error'}`} role={result.ok ? 'status' : 'alert'}>
          {result.message}{result.ok && <> <Link to="/shelves">Go to My Shelves</Link></>}
        </p>
      )}
    </form>
  );
}
