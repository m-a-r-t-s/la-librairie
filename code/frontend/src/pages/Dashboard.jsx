// La LibrAIrie - Analytics dashboard, admins only (owner: Faiz)
//
// Live numbers from the Metrics service (docs/contracts.md, section 7), refreshed every 5 seconds:
//   GET /api/metrics/summary?window=15m                -> totals overall, per service, busiest paths, AI usage
//   GET /api/metrics/timeseries?window=15m&bucket=15s  -> one point per time bucket, for the real-time charts
// The gateway reports every request it routes and the AI service reports every chain run, so the
// charts move as people use the app. Refreshing pauses while the tab is hidden or when paused.
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { LineChart } from '../components/Charts.jsx';
import './Dashboard.css';

const REFRESH_MS = 5000;
// Each window has 60 points on the chart
const WINDOWS = [
  { window: '5m', bucket: '5s', label: 'Last 5 minutes' },
  { window: '15m', bucket: '15s', label: 'Last 15 minutes' },
  { window: '1h', bucket: '1m', label: 'Last hour' },
];
const COLORS = { requests: '#356386', errors: '#a3282b', clientErrors: '#c08a1e', avg: '#356386', p95: '#7a9ab3', ai: '#356386', tokens: '#c08a1e' };

const time = (iso, withSeconds) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(withSeconds && { second: '2-digit' }) });
const pct = (rate) => `${(rate * 100).toFixed(rate > 0 && rate < 0.01 ? 2 : 1)}%`;
const ms = (v) => (v == null ? '–' : `${Math.round(v)} ms`);
const num = (v) => (v == null ? '–' : v.toLocaleString());
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function Dashboard() {
  const [choice, setChoice] = useState(WINDOWS[1]);
  const [paused, setPaused] = useState(false);
  const [data, setData] = useState(null);          // { summary, series, at }
  const [error, setError] = useState(null);
  const inFlight = useRef(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const [summary, series] = await Promise.all([
        apiFetch(`/api/metrics/summary?window=${choice.window}`, { signal: controller.signal }),
        apiFetch(`/api/metrics/timeseries?window=${choice.window}&bucket=${choice.bucket}`, { signal: controller.signal }),
      ]);
      setData({ summary, series, at: new Date() });
      setError(null);
    } catch (err) {
      if (err.name !== 'AbortError') setError(err);
    }
  }, [choice]);

  // Load now, then every REFRESH_MS while visible and not paused
  useEffect(() => {
    if (paused) return undefined;
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); inFlight.current?.abort(); };
  }, [load, paused]);

  return (
    <div className="page db-page">
      <div className="db-header">
        <div>
          <h1 className="page-title">Analytics dashboard</h1>
          <p className="muted db-sub">
            {paused ? 'Paused' : <><span className="db-live" aria-hidden="true" />Live, every {REFRESH_MS / 1000} s</>}
            {data && <> · updated {data.at.toLocaleTimeString()}</>}
          </p>
        </div>
        <div className="db-controls">
          <label className="db-window">
            <span className="db-visually-hidden">Time window</span>
            <select className="input" value={choice.window} onChange={(ev) => setChoice(WINDOWS.find((w) => w.window === ev.target.value))}>
              {WINDOWS.map((w) => <option key={w.window} value={w.window}>{w.label}</option>)}
            </select>
          </label>
          <button type="button" className="button" onClick={() => setPaused((p) => !p)}>{paused ? 'Resume' : 'Pause'}</button>
        </div>
      </div>

      {error && (
        <div className="notice notice--error" role="alert">
          {[0, 502, 503, 504].includes(error.status)
            ? <>The Metrics service isn’t answering ({error.message}).{data ? ' Showing the last numbers received.' : ''}</>
            : error.message}
        </div>
      )}

      {!data && !error && <p className="muted" role="status">Loading metrics…</p>}
      {data && <DashboardView summary={data.summary} series={data.series} />}
    </div>
  );
}

function DashboardView({ summary, series }) {
  const { requests, ai } = summary;
  const withSeconds = series.bucket.endsWith('s');
  const labels = series.points.map((p) => time(p.time, withSeconds));
  const idle = requests.total === 0 && ai.total === 0;

  return (
    <>
      <div className="db-kpis">
        <Kpi label="Requests" value={num(requests.total)} note={`${requests.perMinute} per minute`} />
        <Kpi label="Error rate" value={pct(requests.errorRate)} note={`${plural(requests.errors, 'server error')} · ${plural(requests.clientErrors, 'client error')}`}
          tone={requests.errorRate >= 0.05 ? 'bad' : requests.errorRate > 0 ? 'warn' : 'good'} />
        <Kpi label="Latency" value={ms(requests.avgLatencyMs)} note={`p95 ${ms(requests.p95LatencyMs)}`} />
        <Kpi label="AI runs" value={num(ai.total)} note={`${ai.live} live · ${ai.mock} mock · ${ai.failures} failed`} />
        <Kpi label="AI tokens" value={num(ai.totalTokens)} note={ai.avgDurationMs == null ? 'no runs yet' : `avg run ${ms(ai.avgDurationMs)}`} />
      </div>

      {idle && <div className="notice notice--info">No traffic in this window yet. Use the app in another tab and watch the charts move.</div>}

      <section className="card db-section">
        <h2 className="db-h2">Requests over time</h2>
        <LineChart
          labels={labels}
          label={`Requests and errors per ${series.bucket}, ${summary.window}`}
          series={[
            { name: 'Requests', values: series.points.map((p) => p.requests), color: COLORS.requests },
            { name: 'Server errors (5xx)', values: series.points.map((p) => p.errors), color: COLORS.errors },
            { name: 'Client errors (4xx)', values: series.points.map((p) => p.clientErrors), color: COLORS.clientErrors },
          ]}
        />
      </section>

      <div className="db-grid">
        <section className="card db-section">
          <h2 className="db-h2">Latency</h2>
          <LineChart
            labels={labels}
            height={200}
            label={`Average and p95 latency per ${series.bucket}`}
            series={[
              { name: 'Average', values: series.points.map((p) => p.avgLatencyMs), color: COLORS.avg, unit: 'ms' },
              { name: 'p95', values: series.points.map((p) => p.p95LatencyMs), color: COLORS.p95, unit: 'ms' },
            ]}
          />
        </section>
        <section className="card db-section">
          <h2 className="db-h2">AI usage</h2>
          <LineChart
            labels={labels}
            height={200}
            label={`AI chain runs per ${series.bucket}`}
            series={[
              { name: 'AI runs', values: series.points.map((p) => p.aiRequests), color: COLORS.ai },
              { name: 'Failed', values: series.points.map((p) => p.aiFailures), color: COLORS.errors },
            ]}
          />
        </section>
      </div>

      <section className="card db-section">
        <h2 className="db-h2">Services</h2>
        <Table
          empty="No requests in this window."
          columns={['Service', 'Requests', 'Errors', 'Error rate', 'Avg', 'p95']}
          rows={summary.services.map((s) => [s.service, num(s.total), num(s.errors), pct(s.errorRate), ms(s.avgLatencyMs), ms(s.p95LatencyMs)])}
        />
      </section>

      <div className="db-grid">
        <section className="card db-section">
          <h2 className="db-h2">Busiest endpoints</h2>
          <Table
            empty="No requests in this window."
            columns={['Endpoint', 'Requests', 'Errors', 'Avg']}
            rows={summary.topPaths.map((p) => [<code key="p">{p.method} {p.path}</code>, num(p.total), num(p.errors), ms(p.avgLatencyMs)])}
          />
        </section>
        <section className="card db-section">
          <h2 className="db-h2">AI chains</h2>
          <Table
            empty="No AI runs in this window."
            columns={['Chain', 'Runs', 'Live / mock', 'Failed', 'Tokens', 'Avg']}
            rows={ai.chains.map((c) => [c.chain, num(c.total), `${c.live} / ${c.mock}`, num(c.failures), num(c.totalTokens), ms(c.avgDurationMs)])}
          />
        </section>
      </div>
    </>
  );
}

function Kpi({ label, value, note, tone }) {
  return (
    <div className={`card db-kpi${tone ? ` db-kpi--${tone}` : ''}`}>
      <span className="db-kpi-label">{label}</span>
      <span className="db-kpi-value">{value}</span>
      {note && <span className="db-kpi-note muted">{note}</span>}
    </div>
  );
}

function Table({ columns, rows, empty }) {
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  return (
    <div className="db-table-wrap">
      <table className="db-table">
        <thead><tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
