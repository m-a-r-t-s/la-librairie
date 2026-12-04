// La LibrAIrie - My Reading Year page (owner: Jacob)
//
// An AI summary of the reader's year in books (docs/contracts.md, section 6):
//   POST /api/ai/reading-year { year } -> { year, stats: { booksRead, pagesRead, averageRating },
//        headline, topSubjects, favoriteBook: { workId, title, why }, highlights,
//        suggestionForNextYear, mode, cached }
// The page asks for the current year when it opens, and again whenever another year is chosen.
// A saved result comes back at once (cached: true, no LLM call); a new one takes a few seconds.
// The favorite book's cover comes from the Catalog (GET /api/books/{workId}).

import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import './ReadingYear.css';

const FIRST_YEAR = 2000;   // the AI service accepts 2000 to the current year
const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => thisYear - i);

export default function ReadingYear() {
  const [year, setYear] = useState(thisYear);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);   // { message, details }

  useEffect(() => {
    // A newer year choice cancels the request for the previous one
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    apiFetch('/api/ai/reading-year', { method: 'POST', body: { year }, signal: controller.signal })
      .then((data) => { setResult(data); setLoading(false); })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setResult(null);
        setError({ message: err.message, details: err.details || [] });
        setLoading(false);
      });
    return () => controller.abort();
  }, [year]);

  return (
    <div className="page ry-page">
      <header className="ry-header">
        <h1 className="page-title">My Reading Year</h1>
        <label className="ry-year">
          <span>Year</span>
          <select className="input" value={year} onChange={(ev) => setYear(Number(ev.target.value))}>
            {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </header>

      {loading && (
        <div className="ry-loading" role="status">
          <span className="ry-spinner" aria-hidden="true" />
          Looking back at your {year} in books… a new summary takes a few seconds.
        </div>
      )}

      {error && !loading && (
        <div className="notice notice--error" role="alert">
          {error.message}
          {error.details.length > 0 && <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}

      {result && !loading && <Summary result={result} />}
    </div>
  );
}

function Summary({ result }) {
  const { stats } = result;
  return (
    <article className="ry-summary" aria-labelledby="ry-headline">
      <p className="ry-kicker">Your {result.year} in books</p>
      <h2 id="ry-headline" className="ry-headline">{result.headline}</h2>

      <dl className="ry-stats">
        <Stat label="books read" value={stats.booksRead} />
        <Stat label="pages" value={stats.pagesRead.toLocaleString()} />
        <Stat label="average rating" value={stats.averageRating === null ? "–" : `${Math.round(stats.averageRating * 10) / 10} ★`} />
      </dl>

      {result.favoriteBook && <FavoriteBook favorite={result.favoriteBook} />}

      <div className="ry-columns">
        {result.highlights.length > 0 && (
          <section className="card ry-section">
            <h3>Highlights</h3>
            <ul className="ry-highlights">
              {result.highlights.map((h) => <li key={h}>{h}</li>)}
            </ul>
          </section>
        )}
        {result.topSubjects.length > 0 && (
          <section className="card ry-section">
            <h3>Top subjects</h3>
            <ul className="ry-subjects">
              {result.topSubjects.map((s) => <li key={s}>{s}</li>)}
            </ul>
          </section>
        )}
      </div>

      <section className="card ry-section ry-next">
        <h3>For next year</h3>
        <p>{result.suggestionForNextYear}</p>
      </section>
    </article>
  );
}

function Stat({ label, value }) {
  return (
    <div className="ry-stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function FavoriteBook({ favorite }) {
  const [book, setBook] = useState(null);   // Catalog details, for the cover and authors

  useEffect(() => {
    // Nice to have: without the Catalog the card still shows the title and the reason
    const controller = new AbortController();
    apiFetch(`/api/books/${favorite.workId}`, { signal: controller.signal })
      .then(setBook)
      .catch(() => {});
    return () => controller.abort();
  }, [favorite.workId]);

  return (
    <section className="card ry-favorite" aria-labelledby="ry-favorite-title">
      <div className="ry-cover">
        {book?.coverUrl
          ? <img src={book.coverUrl} alt="" />
          : <span aria-hidden="true">📖</span>}
      </div>
      <div>
        <p className="ry-kicker">Book of the year</p>
        <h3 id="ry-favorite-title" className="ry-favorite-title">{favorite.title}</h3>
        {book?.authors?.length > 0 && <p className="muted ry-favorite-meta">{book.authors.join(', ')}</p>}
        <p className="ry-why">{favorite.why}</p>
      </div>
    </section>
  );
}
