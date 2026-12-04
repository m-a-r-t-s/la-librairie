// La LibrAIrie - AI Recommendations page, "Ask the Concierge" (owner: Jacob)
//
// The reader describes what they feel like reading; the AI Reading Concierge answers with picks,
// each with a reason tied to their history (docs/contracts.md, section 6):
//   POST /api/ai/concierge { request }  -> { followUpQuestion, picks: [{ recommendationId, workId,
//                                           explanation, book }], message?, mode, saved, cached }
// A live answer takes a few seconds (several LLM calls and Catalog searches), so the page shows
// what is happening while it waits.
//
// Each pick can be accepted onto one of the reader's shelves, or rejected (Recommendation service):
//   GET   /api/shelves                                         -> the shelves to choose from
//   PATCH /api/recommendations/{id} { status: "accepted", shelfId }
//   PATCH /api/recommendations/{id} { status: "rejected", reason: "notInterested" | "notNow" }
// A rejected book is never suggested again ("not now": not for 14 days).
//
// Earlier picks still waiting for a decision are listed below the answer:
//   GET /api/recommendations?status=proposed
// If the AI can't answer (the service is down, a service it needs is down, or it took over 30 s),
// the page says so and offers to try again; the earlier picks still work. A "fallback" answer
// (the LLM provider was busy) is marked, since it comes from the simpler backup recommender.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import './Recommendations.css';

const MAX_REQUEST = 500;   // the AI service accepts 1-500 characters
const EARLIER_SHOWN = 5;   // earlier picks shown before "Show all"
// No answer from the AI: unreachable (0), down or invalid output (502), a service it needs is
// down (503), or too slow (504)
const UNAVAILABLE = [0, 502, 503, 504];
const EXAMPLES = [
  'Something like The Lord of the Rings but shorter',
  'A cozy mystery for a rainy weekend',
  'Classic science fiction I haven’t read yet',
];

export default function Recommendations() {
  const [request, setRequest] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState(null);     // the concierge's last answer
  const [error, setError] = useState(null);       // { message, details }
  const [shelves, setShelves] = useState(null);   // null until loaded; accepting needs them
  const [shelvesError, setShelvesError] = useState(null);
  const [decisions, setDecisions] = useState({});  // recommendationId -> { status, shelfName?, reason? }
  const [earlier, setEarlier] = useState(null);    // proposed picks from earlier requests
  const controller = useRef(null);

  // Leaving the page cancels a request that is still running
  useEffect(() => () => controller.current?.abort(), []);

  const loadShelves = useCallback(async () => {
    try {
      const data = await apiFetch('/api/shelves');
      setShelves(data.shelves);
      setShelvesError(null);
    } catch (err) {
      setShelvesError(err.message);
    }
  }, []);
  useEffect(() => { loadShelves(); }, [loadShelves]);

  // Not essential: if it fails, the section is simply not shown
  const loadEarlier = useCallback(async () => {
    try {
      const data = await apiFetch('/api/recommendations?status=proposed');
      setEarlier(data.recommendations);
    } catch {
      setEarlier(null);
    }
  }, []);
  useEffect(() => { loadEarlier(); }, [loadEarlier]);

  /** Accepts or rejects one pick; throws the server's error so the card can show it. */
  const decide = async (recommendationId, change) => {
    const updated = await apiFetch(`/api/recommendations/${recommendationId}`, { method: 'PATCH', body: change });
    const shelfName = change.shelfId ? shelves.find((sh) => sh.id === change.shelfId)?.name : undefined;
    setDecisions((d) => ({ ...d, [recommendationId]: { status: updated.status, reason: updated.reason, shelfName } }));
  };

  const ask = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || asking) return;
    controller.current = new AbortController();
    setAsking(true);
    setError(null);
    try {
      const data = await apiFetch('/api/ai/concierge', {
        method: 'POST',
        body: { request: trimmed },
        signal: controller.current.signal,
      });
      setAnswer({ ...data, request: trimmed });
      loadEarlier();   // the previous answer's open picks move to "earlier"
    } catch (err) {
      if (err.name === 'AbortError') return;
      setError({ message: err.message, details: err.details || [], status: err.status, request: trimmed });
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="page rec-page">
      <h1 className="page-title">Ask the Concierge</h1>
      <p className="muted rec-intro">
        Describe what you feel like reading. The AI looks at your shelves and ratings, searches the
        catalog, and suggests books you don’t have yet, each with a reason.
      </p>

      <RequestForm value={request} onChange={setRequest} onSubmit={() => ask(request)} disabled={asking} />

      {asking && (
        <div className="rec-thinking" role="status">
          <span className="rec-spinner" aria-hidden="true" />
          The concierge is reading your shelves and searching the catalog… this usually takes a few seconds.
        </div>
      )}

      {error && !asking && (UNAVAILABLE.includes(error.status) ? (
        <div className="notice notice--error rec-unavailable" role="alert">
          <p className="rec-unavailable-title">The AI concierge can’t answer right now.</p>
          <p>{error.message}</p>
          <p>
            <button type="button" className="button" onClick={() => ask(error.request)}>Try again</button>
            {earlier?.length > 0 && <span className="rec-unavailable-hint">Your earlier picks below still work.</span>}
          </p>
        </div>
      ) : (
        <div className="notice notice--error" role="alert">
          {error.message}
          {error.details.length > 0 && <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      ))}

      {answer && !asking && (
        <Answer
          answer={answer}
          shelves={shelves}
          shelvesError={shelvesError}
          onRetryShelves={loadShelves}
          decisions={decisions}
          onDecide={decide}
          onAskAgain={(text) => { setRequest(text); ask(text); }}
        />
      )}

      <EarlierPicks
        // Not the picks the current answer already shows
        recommendations={(earlier || []).filter((r) => !answer?.picks.some((p) => p.recommendationId === r.id))}
        shelves={shelves}
        decisions={decisions}
        onDecide={decide}
      />
    </div>
  );
}

function EarlierPicks({ recommendations, shelves, decisions, onDecide }) {
  const [showAll, setShowAll] = useState(false);
  if (!recommendations.length) return null;
  const shown = showAll ? recommendations : recommendations.slice(0, EARLIER_SHOWN);
  return (
    <section className="rec-earlier" aria-labelledby="rec-earlier-heading">
      <h2 id="rec-earlier-heading" className="rec-answer-title">Waiting for your decision</h2>
      <p className="muted rec-earlier-intro">Picks from your earlier requests that you haven’t added or rejected yet.</p>
      <ul className="rec-picks">
        {shown.map((r) => (
          <PickCard
            key={r.id}
            pick={{ recommendationId: r.id, workId: r.workId, explanation: r.explanation, book: r.book }}
            context={<>For “{r.request}” · {new Date(r.createdAt).toLocaleDateString()}</>}
            shelves={shelves}
            decision={decisions[r.id]}
            onDecide={(change) => onDecide(r.id, change)}
          />
        ))}
      </ul>
      {recommendations.length > EARLIER_SHOWN && (
        <p className="rec-again">
          <button type="button" className="link-button" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer' : `Show all ${recommendations.length}`}
          </button>
        </p>
      )}
    </section>
  );
}

function RequestForm({ value, onChange, onSubmit, disabled }) {
  const left = MAX_REQUEST - value.length;
  return (
    <form
      className="card rec-form"
      onSubmit={(ev) => { ev.preventDefault(); onSubmit(); }}
    >
      <label className="rec-label" htmlFor="rec-request">What would you like to read?</label>
      <textarea
        id="rec-request"
        className="input rec-textarea"
        rows={3}
        maxLength={MAX_REQUEST}
        placeholder="e.g. Something like The Lord of the Rings but shorter"
        value={value}
        onChange={(ev) => onChange(ev.target.value)}
        onKeyDown={(ev) => {
          // Enter asks; Shift+Enter adds a new line
          if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); onSubmit(); }
        }}
      />
      <div className="rec-form-row">
        <div className="rec-examples" aria-label="Examples">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="rec-chip" disabled={disabled} onClick={() => onChange(ex)}>
              {ex}
            </button>
          ))}
        </div>
        <span className={`rec-count${left < 50 ? ' is-low' : ''}`} aria-live="polite">{left} characters left</span>
        <button type="submit" className="button button--primary" disabled={disabled || !value.trim()}>
          {disabled ? 'Asking…' : 'Get recommendations'}
        </button>
      </div>
    </form>
  );
}

function Answer({ answer, shelves, shelvesError, onRetryShelves, decisions, onDecide, onAskAgain }) {
  const { picks, followUpQuestion, message } = answer;

  if (!picks.length) {
    return (
      <section className="rec-answer" aria-labelledby="rec-answer-heading">
        <h2 id="rec-answer-heading" className="rec-answer-title">
          {followUpQuestion ? 'The concierge has a question' : 'No new books this time'}
        </h2>
        <div className="card rec-empty">
          <p>{followUpQuestion || message || 'No new matches found; try a broader request.'}</p>
          {followUpQuestion && (
            <p className="muted">Add your answer to the request above and ask again.</p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="rec-answer" aria-labelledby="rec-answer-heading">
      <div className="rec-answer-header">
        <h2 id="rec-answer-heading" className="rec-answer-title">
          {picks.length === 1 ? '1 pick' : `${picks.length} picks`} for “{answer.request}”
        </h2>
        <AnswerBadges answer={answer} />
      </div>
      {answer.mode === 'fallback' && (
        <div className="notice notice--info" role="status">
          The AI provider is busy right now, so these picks come from the simpler backup recommender
          (books in your favorite subject). Try again in a minute for picks written by the AI.
        </div>
      )}
      {shelvesError && (
        <div className="notice notice--error" role="alert">
          Your shelves could not be loaded, so picks can’t be added yet: {shelvesError}{' '}
          <button type="button" className="link-button" onClick={onRetryShelves}>Try again</button>
        </div>
      )}
      <ul className="rec-picks">
        {picks.map((p) => (
          <PickCard
            key={p.workId}
            pick={p}
            shelves={shelves}
            decision={p.recommendationId ? decisions[p.recommendationId] : null}
            onDecide={(change) => onDecide(p.recommendationId, change)}
          />
        ))}
      </ul>
      <p className="rec-again">
        <button type="button" className="link-button" onClick={() => onAskAgain(answer.request)}>Ask again</button>
        {/* Fallback answers and unsaved picks are not cached, so asking again gives new picks */}
        {answer.mode !== 'fallback' && answer.saved !== false && (
          <>{' '}<span className="muted">(the same request within 10 minutes gives the same picks)</span></>
        )}
      </p>
    </section>
  );
}

function AnswerBadges({ answer }) {
  return (
    <div className="rec-badges">
      {answer.mode === 'live' && <span className="rec-badge">AI</span>}
      {answer.mode === 'fallback' && <span className="rec-badge rec-badge--muted" title="The LLM provider was busy or down">Backup</span>}
      {answer.mode === 'mock' && <span className="rec-badge rec-badge--muted" title="AI_MOCK=true or no LLM key">Demo mode</span>}
      {answer.cached && <span className="rec-badge rec-badge--muted" title="The same request in the last 10 minutes">From earlier</span>}
    </div>
  );
}

function PickCard({ pick, context, shelves, decision, onDecide }) {
  const { explanation } = pick;
  const book = pick.book || { title: pick.workId };   // the Catalog may not know an old pick any more
  const meta = [book.authors?.join(', '), book.firstPublishYear, book.pageCount && `${book.pageCount} pages`]
    .filter(Boolean).join(' · ');
  return (
    <li className="card rec-pick">
      <div className="rec-cover">
        {book.coverUrl
          ? <img src={book.coverUrl} alt="" loading="lazy" />
          : <span className="rec-cover-none" aria-hidden="true">📖</span>}
      </div>
      <div className="rec-pick-body">
        <h3 className="rec-pick-title">{book.title}</h3>
        {meta && <p className="muted rec-pick-meta">{meta}</p>}
        {context && <p className="rec-pick-context">{context}</p>}
        <p className="rec-why"><strong>Why:</strong> {explanation}</p>
        {decision
          ? <Decision decision={decision} />
          : <PickActions pick={pick} shelves={shelves} onDecide={onDecide} />}
      </div>
    </li>
  );
}

const REJECTED_TEXT = {
  notInterested: 'Not interested. It won’t be suggested again.',
  notNow: 'Not now. It won’t be suggested for the next 14 days.',
};

function Decision({ decision }) {
  if (decision.status === 'accepted') {
    return (
      <p className="rec-decision rec-decision--accepted" role="status">
        ✓ Added to {decision.shelfName ? <strong>{decision.shelfName}</strong> : 'your shelf'}.{' '}
        <Link to="/shelves">Open My Shelves</Link>
      </p>
    );
  }
  return <p className="rec-decision" role="status">{REJECTED_TEXT[decision.reason] || 'Rejected.'}</p>;
}

// A 409 means either the book is already on that shelf (the monolith; the pick stays open, so
// another shelf can be chosen) or the pick was already decided (the Recommendation service)
function friendlyError(err, pick, shelf) {
  if (err.status === 409 && /already on shelf/i.test(err.message)) {
    return `“${pick.book?.title || pick.workId}” is already on ${shelf ? `“${shelf.name}”` : 'that shelf'}. Choose another shelf, or reject it.`;
  }
  const decided = err.status === 409 && err.message.match(/was already (accepted|rejected)/i);
  if (decided) return `You already ${decided[1].toLowerCase()} this pick.`;
  return err.message;
}

function PickActions({ pick, shelves, onDecide }) {
  const [shelfId, setShelfId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Picks the Recommendation service could not save have no id, so they can't be accepted or rejected
  if (!pick.recommendationId) {
    return <p className="muted rec-unsaved">This pick couldn’t be saved, so it can’t be added to a shelf right now.</p>;
  }
  if (shelves === null) return null;   // still loading, or failed (the message above the picks says so)
  if (!shelves.length) {
    return (
      <p className="muted rec-unsaved">
        <Link to="/shelves">Create a shelf</Link> to add this book to it.
      </p>
    );
  }

  const chosen = shelfId || String(shelves[0].id);
  const run = async (change) => {
    setBusy(true);
    setError(null);
    try {
      await onDecide(change);
    } catch (err) {
      setError(friendlyError(err, pick, shelves.find((sh) => sh.id === change.shelfId)));
      setBusy(false);
    }
  };

  const selectId = `rec-shelf-${pick.recommendationId}`;
  return (
    <div className="rec-actions">
      <div className="rec-accept">
        <label className="rec-visually-hidden" htmlFor={selectId}>Shelf for {pick.book?.title || pick.workId}</label>
        <select id={selectId} className="input rec-select" value={chosen} disabled={busy}
          onChange={(ev) => setShelfId(ev.target.value)}>
          {shelves.map((sh) => <option key={sh.id} value={sh.id}>{sh.name}</option>)}
        </select>
        <button type="button" className="button button--primary" disabled={busy}
          onClick={() => run({ status: 'accepted', shelfId: Number(chosen) })}>
          Add to shelf
        </button>
      </div>
      <div className="rec-reject">
        <button type="button" className="button button--ghost" disabled={busy}
          onClick={() => run({ status: 'rejected', reason: 'notNow' })}>
          Not now
        </button>
        <button type="button" className="button button--ghost" disabled={busy}
          onClick={() => run({ status: 'rejected', reason: 'notInterested' })}>
          Not interested
        </button>
      </div>
      {error && <p className="rec-action-error" role="alert">{error}</p>}
    </div>
  );
}
