// La LibrAIrie - Reading Stats page (owner: Faiz)
//
// A signed-in reader's year in numbers, from the Reading Stats service (docs/contracts.md, section 6):
//   GET /api/stats/me?year=2026 -> { year, booksRead, pagesRead, averageRating,
//                                    topSubjects: [{ subject, count }], monthly: [{ month, booksRead, pagesRead }] }
// A book counts in the year it was marked "read" on a shelf. The chart switches between books
// and pages per month; the AI summary of the same year is on My Reading Year.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { BarChart } from '../components/Charts.jsx';
import './Stats.css';

const MIN_YEAR = 2000;   // the service accepts 2000 to this year
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function Stats() {
  const thisYear = new Date().getFullYear();
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('year'));
  const year = Number.isInteger(asked) && asked >= MIN_YEAR && asked <= thisYear ? asked : thisYear;

  const [state, setState] = useState({ status: 'loading' });
  const [measure, setMeasure] = useState('booksRead');   // what the monthly chart shows

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    apiFetch(`/api/stats/me?year=${year}`, { signal: controller.signal })
      .then((stats) => setState({ status: 'done', stats }))
      .catch((err) => { if (err.name !== 'AbortError') setState({ status: 'error', error: err }); });
    return () => controller.abort();
  }, [year]);

  const years = [];
  for (let y = thisYear; y >= Math.max(MIN_YEAR, thisYear - 10); y -= 1) years.push(y);

  return (
    <div className="page st-page">
      <div className="st-header">
        <h1 className="page-title">Reading Stats</h1>
        <label className="st-year">Year
          <select className="input" value={year} onChange={(ev) => setParams({ year: ev.target.value })}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>

      {state.status === 'loading' && <p className="muted" role="status">Counting your books…</p>}

      {state.status === 'error' && (
        <div className="notice notice--error" role="alert">
          {[0, 502, 503, 504].includes(state.error.status)
            ? <>Your stats can’t be loaded right now ({state.error.message}). Please try again in a moment.</>
            : state.error.message}
        </div>
      )}

      {state.status === 'done' && <StatsView stats={state.stats} measure={measure} setMeasure={setMeasure} />}
    </div>
  );
}

function StatsView({ stats, measure, setMeasure }) {
  if (stats.booksRead === 0) {
    return (
      <div className="card st-empty">
        <p><strong>No books marked “read” in {stats.year} yet.</strong></p>
        <p className="muted">When you finish a book, set its status to “Read” on <Link to="/shelves">My Shelves</Link>, and it shows up here.</p>
        <p><Link to="/search" className="button button--primary">Find a book</Link></p>
      </div>
    );
  }

  const pagesLabel = measure === 'pagesRead';
  const chartData = stats.monthly.map((m) => ({
    label: MONTHS[m.month - 1],
    value: m[measure],
    title: `${MONTH_NAMES[m.month - 1]}: ${m.booksRead} ${m.booksRead === 1 ? 'book' : 'books'}, ${m.pagesRead.toLocaleString()} pages`,
  }));
  const busiest = [...stats.monthly].sort((a, b) => b.booksRead - a.booksRead)[0];
  const maxSubject = Math.max(...stats.topSubjects.map((s) => s.count), 1);

  return (
    <>
      <div className="st-kpis">
        <Kpi label="Books read" value={stats.booksRead} />
        <Kpi label="Pages read" value={stats.pagesRead.toLocaleString()} note={stats.pagesRead === 0 ? 'page counts unknown' : null} />
        <Kpi label="Average rating" value={stats.averageRating == null ? '–' : `${stats.averageRating.toFixed(1)} / 5`}
          note={stats.averageRating == null ? 'no ratings yet' : <Stars rating={stats.averageRating} />} />
        <Kpi label="Busiest month" value={MONTH_NAMES[busiest.month - 1]}
          note={`${busiest.booksRead} ${busiest.booksRead === 1 ? 'book' : 'books'}`} />
      </div>

      <section className="card st-section">
        <div className="st-section-head">
          <h2 className="st-h2">Month by month</h2>
          <div className="st-toggle" role="group" aria-label="Show">
            <button type="button" aria-pressed={!pagesLabel} className={!pagesLabel ? 'is-on' : ''} onClick={() => setMeasure('booksRead')}>Books</button>
            <button type="button" aria-pressed={pagesLabel} className={pagesLabel ? 'is-on' : ''} onClick={() => setMeasure('pagesRead')}>Pages</button>
          </div>
        </div>
        <BarChart data={chartData} label={`${pagesLabel ? 'Pages' : 'Books'} read per month in ${stats.year}`} />
      </section>

      <div className="st-grid">
        <section className="card st-section">
          <h2 className="st-h2">Top subjects</h2>
          {stats.topSubjects.length === 0 ? <p className="muted">No subjects on these books.</p> : (
            <ul className="st-subjects">
              {stats.topSubjects.map((s) => (
                <li key={s.subject}>
                  <span className="st-subject-name">{s.subject}</span>
                  <span className="st-subject-bar" aria-hidden="true"><span style={{ width: `${(s.count / maxSubject) * 100}%` }} /></span>
                  <span className="st-subject-count">{s.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card st-section st-ai">
          <h2 className="st-h2">Your year, in words</h2>
          <p className="muted">Want a summary of {stats.year}: your book of the year, highlights and a suggestion for next year?</p>
          <Link to="/year" className="button button--primary">See My Reading Year</Link>
        </section>
      </div>
      <p className="muted st-note">A book counts in the month it was marked “read”. Pages only include books whose page count is known.</p>
    </>
  );
}

function Kpi({ label, value, note }) {
  return (
    <div className="card st-kpi">
      <span className="st-kpi-label">{label}</span>
      <span className="st-kpi-value">{value}</span>
      {note && <span className="st-kpi-note muted">{note}</span>}
    </div>
  );
}

function Stars({ rating }) {
  const full = Math.round(rating);
  return <span className="st-stars" aria-label={`${rating.toFixed(1)} out of 5 stars`}>{'★'.repeat(full)}{'☆'.repeat(5 - full)}</span>;
}
