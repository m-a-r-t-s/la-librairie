// La LibrAIrie - My Reading Year page (owner: Jacob)
//
// An AI summary of the reader's year in books (docs/contracts.md, section 6):
//   POST /api/ai/reading-year { year } -> { year, stats: { booksRead, pagesRead, averageRating },
//        headline, topSubjects, favoriteBook: { workId, title, why }, highlights,
//        suggestionForNextYear, mode, cached }
// The page asks for the current year when it opens, and again whenever another year is chosen.
// A saved result comes back at once (cached: true, no LLM call); a new one takes a few seconds.
// The favorite book's cover comes from the Catalog (GET /api/books/{workId}).
//
// Other states: a year with no books read gets a fixed answer (favoriteBook: null) and a link to
// My Shelves; a saved summary says so; a "fallback" answer (the LLM provider was busy) is marked
// and not saved, so trying again later gives the AI's summary; and if the summary can't be made
// (a service is down, or it took over 30 s) the page says so and offers to try again.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import './ReadingYear.css';

const FIRST_YEAR = 2000;   // the AI service accepts 2000 to the current year
const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => thisYear - i);
// No summary: unreachable (0), a service is down or the AI's answer was invalid (502),
// Reading Stats or the core API is down (503), or too slow (504)
const UNAVAILABLE = [0, 502, 503, 504];

export default function ReadingYear() {
  const [year, setYear] = useState(thisYear);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);   // { message, details, status }
  const [attempt, setAttempt] = useState(0);  // "Try again" asks for the same year again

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
        setError({ message: err.message, details: err.details || [], status: err.status });
        setLoading(false);
      });
    return () => controller.abort();
  }, [year, attempt]);

  const tryAgain = () => setAttempt((n) => n + 1);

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

      {error && !loading && (UNAVAILABLE.includes(error.status) ? (
        <div className="notice notice--error ry-unavailable" role="alert">
          <p className="ry-unavailable-title">Your Reading Year can’t be made right now.</p>
          <p>{error.message}</p>
          <p><button type="button" className="button" onClick={tryAgain}>Try again</button></p>
        </div>
      ) : (
        <div className="notice notice--error" role="alert">
          {error.message}
          {error.details.length > 0 && <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      ))}

      {result && !loading && <Summary result={result} onTryAgain={tryAgain} />}
    </div>
  );
}

function Summary({ result, onTryAgain }) {
  const { stats } = result;

  // Nothing marked as read that year: a fixed answer from the AI service, no LLM call
  if (!result.favoriteBook) {
    return (
      <article className="ry-summary" aria-labelledby="ry-headline">
        <p className="ry-kicker">Your {result.year} in books</p>
        <h2 id="ry-headline" className="ry-headline">{result.headline}</h2>
        <div className="card ry-empty">
          <p>{result.suggestionForNextYear}</p>
          <p><Link className="button button--primary" to="/shelves">Go to My Shelves</Link></p>
        </div>
      </article>
    );
  }

  return (
    <article className="ry-summary" aria-labelledby="ry-headline">
      <div className="ry-summary-top">
        <p className="ry-kicker">Your {result.year} in books</p>
        <SourceBadge result={result} />
      </div>
      <h2 id="ry-headline" className="ry-headline">{result.headline}</h2>

      {result.mode === 'fallback' && (
        <div className="notice notice--info ry-note" role="status">
          The AI provider is busy right now, so this summary comes from the simpler backup writer and
          isn’t saved.{' '}
          <button type="button" className="link-button" onClick={onTryAgain}>Try again</button> in a
          minute for the AI’s version.
        </div>
      )}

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

      {result.cached && (
        <p className="muted ry-saved">
          This is your saved summary. A new one is written when your books, pages or average rating
          for {result.year} change.
        </p>
      )}
    </article>
  );
}

function SourceBadge({ result }) {
  if (result.mode === 'fallback') return <span className="ry-badge ry-badge--muted" title="The LLM provider was busy or down">Backup</span>;
  if (result.mode === 'mock') return <span className="ry-badge ry-badge--muted" title="AI_MOCK=true or no LLM key">Demo mode</span>;
  return <span className="ry-badge">{result.cached ? 'AI · saved' : 'AI'}</span>;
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
