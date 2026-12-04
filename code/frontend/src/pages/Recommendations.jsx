// La LibrAIrie - AI Recommendations page, "Ask the Concierge" (owner: Jacob)
//
// The reader describes what they feel like reading; the AI Reading Concierge answers with picks,
// each with a reason tied to their history (docs/contracts.md, section 6):
//   POST /api/ai/concierge { request }  -> { followUpQuestion, picks: [{ recommendationId, workId,
//                                           explanation, book }], message?, mode, saved, cached }
// A live answer takes a few seconds (several LLM calls and Catalog searches), so the page shows
// what is happening while it waits.

import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import './Recommendations.css';

const MAX_REQUEST = 500;   // the AI service accepts 1-500 characters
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
  const controller = useRef(null);

  // Leaving the page cancels a request that is still running
  useEffect(() => () => controller.current?.abort(), []);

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
    } catch (err) {
      if (err.name === 'AbortError') return;
      setError({ message: err.message, details: err.details || [] });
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

      {error && !asking && (
        <div className="notice notice--error" role="alert">
          {error.message}
          {error.details.length > 0 && <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}

      {answer && !asking && <Answer answer={answer} onAskAgain={(text) => { setRequest(text); ask(text); }} />}
    </div>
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

function Answer({ answer, onAskAgain }) {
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
      <ul className="rec-picks">
        {picks.map((p) => <PickCard key={p.workId} pick={p} />)}
      </ul>
      <p className="rec-again">
        <button type="button" className="link-button" onClick={() => onAskAgain(answer.request)}>Ask again</button>
        {' '}<span className="muted">(the same request within 10 minutes gives the same picks)</span>
      </p>
    </section>
  );
}

function AnswerBadges({ answer }) {
  return (
    <div className="rec-badges">
      {answer.mode === 'live' && <span className="rec-badge">AI</span>}
      {answer.mode === 'mock' && <span className="rec-badge rec-badge--muted" title="AI_MOCK=true or no LLM key">Demo mode</span>}
      {answer.cached && <span className="rec-badge rec-badge--muted" title="The same request in the last 10 minutes">From earlier</span>}
    </div>
  );
}

function PickCard({ pick }) {
  const { book, explanation } = pick;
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
        <p className="rec-why"><strong>Why:</strong> {explanation}</p>
      </div>
    </li>
  );
}
