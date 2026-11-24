// La LibrAIrie - My Shelves page (owner: Martha)
//
// Everything on this page comes from the GraphQL service:
//   - one query (myShelves) loads every shelf with its books and their Catalog details
//   - six mutations change shelves and books (create, rename, delete shelf; add, update, remove book)
// After each change the page reloads with the same single query, so it always shows what the server stored.
//
// Plugging it into the app: put this file in src/pages/ and MyShelves.css next to it,
// lib/graphql.js in src/lib/, then add one route, e.g. <Route path="/shelves" element={<MyShelves />} />.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { gql } from '../lib/graphql';
import './MyShelves.css';

const PAGE_QUERY = `
  query MyShelvesPage {
    myShelves {
      id
      name
      entryCount
      entries(first: 100) {
        id
        status
        rating
        notes
        addedAt
        book { workId title authors coverUrl firstPublishYear }
      }
    }
  }`;

const CREATE_SHELF = `mutation ($input: CreateShelfInput!) { createShelf(input: $input) { id } }`;
const RENAME_SHELF = `mutation ($id: ID!, $name: String!) { renameShelf(id: $id, name: $name) { id } }`;
const DELETE_SHELF = `mutation ($id: ID!) { deleteShelf(id: $id) }`;
const ADD_TO_SHELF = `mutation ($input: AddToShelfInput!) { addToShelf(input: $input) { id } }`;
const UPDATE_ENTRY = `mutation ($input: UpdateShelfEntryInput!) { updateShelfEntry(input: $input) { id } }`;
const REMOVE_ENTRY = `mutation ($shelfId: ID!, $workId: ID!) { removeFromShelf(shelfId: $shelfId, workId: $workId) }`;

const STATUSES = [
  { value: 'WANT_TO_READ', label: 'Want to read' },
  { value: 'READING', label: 'Reading' },
  { value: 'READ', label: 'Read' },
];
const statusLabel = (value) => (STATUSES.find((s) => s.value === value) || {}).label || value;

export default function MyShelves() {
  const [shelves, setShelves] = useState(null);   // null while the first load runs
  const [selectedId, setSelectedId] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice] = useState(null);     // { kind: 'error' | 'ok', text }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await gql(PAGE_QUERY);
      setShelves(data.myShelves);
      setLoadError(null);
      return data.myShelves;
    } catch (err) {
      setLoadError(err.message);
      return null;
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Keep a valid shelf selected (the first one by default, or after the selected one is deleted)
  useEffect(() => {
    if (!shelves) return;
    if (!shelves.some((s) => s.id === selectedId)) setSelectedId(shelves.length ? shelves[0].id : null);
  }, [shelves, selectedId]);

  /** Runs a mutation, reloads the page data, and shows a short message. */
  const run = async (query, variables, okText) => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await gql(query, variables);
      await load();
      if (okText) setNotice({ kind: 'ok', text: okText });
      return data;
    } catch (err) {
      setNotice({ kind: 'error', text: err.message });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const selected = useMemo(() => (shelves || []).find((s) => s.id === selectedId) || null, [shelves, selectedId]);
  const visibleEntries = useMemo(() => {
    if (!selected) return [];
    return filter === 'ALL' ? selected.entries : selected.entries.filter((e) => e.status === filter);
  }, [selected, filter]);

  if (shelves === null && !loadError) {
    return <div className="ms-page"><p className="ms-muted" role="status">Loading your shelves…</p></div>;
  }
  if (shelves === null) {
    return (
      <div className="ms-page">
        <h1 className="ms-title">My Shelves</h1>
        <div className="ms-notice ms-notice--error" role="alert">
          {loadError} <button type="button" className="ms-link" onClick={load}>Try again</button>
        </div>
      </div>
    );
  }

  return (
    <div className="ms-page">
      <header className="ms-header">
        <h1 className="ms-title">My Shelves</h1>
        <NewShelfForm
          disabled={busy}
          onCreate={async (name) => {
            const data = await run(CREATE_SHELF, { input: { name } }, `Created “${name}”.`);
            if (data) setSelectedId(data.createShelf.id);
            return !!data;
          }}
        />
      </header>

      {notice && (
        <div className={`ms-notice ms-notice--${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.text}
          <button type="button" className="ms-notice-close" aria-label="Dismiss message" onClick={() => setNotice(null)}>×</button>
        </div>
      )}

      {shelves.length === 0 ? (
        <div className="ms-empty">
          <p className="ms-empty-title">You don't have any shelves yet.</p>
          <p className="ms-muted">Create one above, for example “Favourites” or “Summer reading”.</p>
        </div>
      ) : (
        <div className="ms-layout">
          <nav className="ms-shelf-list" aria-label="Your shelves">
            {shelves.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`ms-shelf-tab${s.id === selectedId ? ' is-active' : ''}`}
                aria-current={s.id === selectedId ? 'true' : undefined}
                onClick={() => { setSelectedId(s.id); setFilter('ALL'); }}
              >
                <span className="ms-shelf-name">{s.name}</span>
                <span className="ms-count">{s.entryCount}</span>
              </button>
            ))}
          </nav>

          {selected && (
            <section className="ms-shelf" aria-labelledby="ms-shelf-heading">
              <ShelfHeader
                key={selected.id}
                shelf={selected}
                disabled={busy}
                onRename={(name) => run(RENAME_SHELF, { id: selected.id, name }, `Renamed to “${name}”.`)}
                onDelete={() => {
                  const books = selected.entryCount === 1 ? '1 book' : `${selected.entryCount} books`;
                  if (window.confirm(`Delete “${selected.name}” and the ${books} on it?`)) {
                    run(DELETE_SHELF, { id: selected.id }, `Deleted “${selected.name}”.`);
                  }
                }}
              />

              <div className="ms-filters" role="group" aria-label="Filter by reading status">
                {[{ value: 'ALL', label: 'All' }, ...STATUSES].map((f) => {
                  const n = f.value === 'ALL' ? selected.entries.length : selected.entries.filter((e) => e.status === f.value).length;
                  return (
                    <button
                      key={f.value}
                      type="button"
                      className={`ms-chip${filter === f.value ? ' is-active' : ''}`}
                      aria-pressed={filter === f.value}
                      onClick={() => setFilter(f.value)}
                    >
                      {f.label} <span className="ms-chip-count">{n}</span>
                    </button>
                  );
                })}
              </div>

              {visibleEntries.length === 0 ? (
                <p className="ms-muted ms-none">
                  {selected.entries.length === 0
                    ? 'No books on this shelf yet. Add one from Search, or by its Open Library ID below.'
                    : `No books marked “${statusLabel(filter)}” on this shelf.`}
                </p>
              ) : (
                <ul className="ms-entries">
                  {visibleEntries.map((e) => (
                    <EntryCard
                      key={e.id}
                      entry={e}
                      disabled={busy}
                      onUpdate={(changes) => run(UPDATE_ENTRY, { input: { shelfId: selected.id, workId: e.book.workId, ...changes } })}
                      onRemove={() => run(REMOVE_ENTRY, { shelfId: selected.id, workId: e.book.workId }, `Removed “${e.book.title}”.`)}
                    />
                  ))}
                </ul>
              )}

              <AddByIdForm
                disabled={busy}
                onAdd={(workId) => run(ADD_TO_SHELF, { input: { shelfId: selected.id, workId } }, 'Book added.')}
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function NewShelfForm({ onCreate, disabled }) {
  const [name, setName] = useState('');
  return (
    <form
      className="ms-inline-form"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const trimmed = name.trim();
        if (trimmed && (await onCreate(trimmed))) setName('');
      }}
    >
      <label className="ms-visually-hidden" htmlFor="ms-new-shelf">New shelf name</label>
      <input id="ms-new-shelf" className="ms-input" placeholder="New shelf name" maxLength={100}
        value={name} onChange={(ev) => setName(ev.target.value)} />
      <button type="submit" className="ms-button ms-button--primary" disabled={disabled || !name.trim()}>Create shelf</button>
    </form>
  );
}

function ShelfHeader({ shelf, onRename, onDelete, disabled }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(shelf.name);

  if (editing) {
    return (
      <form
        className="ms-shelf-header ms-inline-form"
        onSubmit={async (ev) => {
          ev.preventDefault();
          const trimmed = name.trim();
          if (!trimmed || trimmed === shelf.name) { setEditing(false); return; }
          if (await onRename(trimmed)) setEditing(false);
        }}
      >
        <label className="ms-visually-hidden" htmlFor="ms-rename">Shelf name</label>
        <input id="ms-rename" className="ms-input ms-input--title" maxLength={100} autoFocus
          value={name} onChange={(ev) => setName(ev.target.value)} />
        <button type="submit" className="ms-button ms-button--primary" disabled={disabled}>Save</button>
        <button type="button" className="ms-button" onClick={() => { setName(shelf.name); setEditing(false); }}>Cancel</button>
      </form>
    );
  }
  return (
    <div className="ms-shelf-header">
      <h2 id="ms-shelf-heading" className="ms-shelf-title">{shelf.name}</h2>
      <div className="ms-actions">
        <button type="button" className="ms-button" onClick={() => setEditing(true)} disabled={disabled}>Rename</button>
        <button type="button" className="ms-button ms-button--danger" onClick={onDelete} disabled={disabled}>Delete shelf</button>
      </div>
    </div>
  );
}

function EntryCard({ entry, onUpdate, onRemove, disabled }) {
  const { book } = entry;
  const [notes, setNotes] = useState(entry.notes || '');
  useEffect(() => { setNotes(entry.notes || ''); }, [entry.notes]);

  const saveNotes = () => {
    const next = notes.trim();
    if (next !== (entry.notes || '')) onUpdate({ notes: next === '' ? null : next });
  };

  return (
    <li className="ms-entry">
      {book.coverUrl
        ? <img className="ms-cover" src={book.coverUrl} alt="" loading="lazy" />
        : <div className="ms-cover ms-cover--blank" aria-hidden="true">{book.title.slice(0, 1)}</div>}

      <div className="ms-entry-body">
        <div className="ms-entry-top">
          <div>
            <h3 className="ms-book-title">{book.title}</h3>
            <p className="ms-muted ms-book-meta">
              {book.authors.length ? book.authors.join(', ') : 'Unknown author'}
              {book.firstPublishYear ? ` · ${book.firstPublishYear}` : ''}
            </p>
          </div>
          <button type="button" className="ms-icon-button" onClick={onRemove} disabled={disabled}
            aria-label={`Remove ${book.title} from this shelf`} title="Remove from shelf">×</button>
        </div>

        <div className="ms-entry-controls">
          <label className="ms-field">
            <span className="ms-visually-hidden">Reading status of {book.title}</span>
            <select className={`ms-select ms-status--${entry.status.toLowerCase()}`} value={entry.status} disabled={disabled}
              onChange={(ev) => onUpdate({ status: ev.target.value })}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <Stars value={entry.rating} title={book.title} disabled={disabled}
            onChange={(rating) => onUpdate({ rating })} />
        </div>

        <label className="ms-field ms-notes">
          <span className="ms-visually-hidden">Notes on {book.title}</span>
          <textarea className="ms-input ms-textarea" rows={2} placeholder="Add a note…" maxLength={2000}
            value={notes} onChange={(ev) => setNotes(ev.target.value)} onBlur={saveNotes} />
        </label>
      </div>
    </li>
  );
}

/** 1–5 stars; clicking the current rating clears it (sends null). */
function Stars({ value, onChange, title, disabled }) {
  return (
    <div className="ms-stars" role="group" aria-label={`Your rating of ${title}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`ms-star${value && n <= value ? ' is-on' : ''}`}
          aria-label={value === n ? `Clear rating (now ${n} of 5)` : `Rate ${n} of 5`}
          aria-pressed={value === n}
          disabled={disabled}
          onClick={() => onChange(value === n ? null : n)}
        >★</button>
      ))}
    </div>
  );
}

/** Until the Search page exists, books can be added by their Open Library work ID (e.g. OL27448W). */
function AddByIdForm({ onAdd, disabled }) {
  const [workId, setWorkId] = useState('');
  return (
    <form
      className="ms-add"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const id = workId.trim().toUpperCase();
        if (id && (await onAdd(id))) setWorkId('');
      }}
    >
      <label className="ms-add-label" htmlFor="ms-add-id">Add a book by Open Library ID</label>
      <div className="ms-inline-form">
        <input id="ms-add-id" className="ms-input" placeholder="e.g. OL27448W" maxLength={20}
          value={workId} onChange={(ev) => setWorkId(ev.target.value)} />
        <button type="submit" className="ms-button" disabled={disabled || !workId.trim()}>Add</button>
      </div>
    </form>
  );
}
