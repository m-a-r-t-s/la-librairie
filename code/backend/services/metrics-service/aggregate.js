// Turns stored events into the numbers the dashboard shows (docs/contracts.md, section 7).
//
// "errors" are 5xx answers (something broke on our side); 4xx answers (bad input, no token,
// not found) are counted separately as clientErrors, since they are usually the caller's mistake.
const round = (n, digits = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** digits) / 10 ** digits : null);
const average = (values) => (values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null);
const sum = (values) => values.reduce((a, b) => a + b, 0);

/** Nearest-rank percentile (p in 0..100); null for an empty list */
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return round(sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]);
}

function requestStats(events, windowMs) {
  const durations = events.map((e) => e.durationMs);
  const errors = events.filter((e) => e.status >= 500).length;
  return {
    total: events.length,
    errors,
    clientErrors: events.filter((e) => e.status >= 400 && e.status < 500).length,
    errorRate: events.length ? round(errors / events.length, 4) : 0,
    perMinute: round(events.length / (windowMs / 60_000), 2),
    avgLatencyMs: average(durations),
    p95LatencyMs: percentile(durations, 95),
  };
}

function groupBy(events, key) {
  const groups = new Map();
  for (const e of events) {
    const k = key(e);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  return groups;
}

function aiStats(events) {
  const promptTokens = sum(events.map((e) => e.promptTokens));
  const completionTokens = sum(events.map((e) => e.completionTokens));
  return {
    total: events.length,
    failures: events.filter((e) => !e.ok).length,
    live: events.filter((e) => !e.mock).length,
    mock: events.filter((e) => e.mock).length,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    avgDurationMs: average(events.map((e) => e.durationMs)),
  };
}

/** Totals for the window ending now */
function summary(store, windowMs, windowLabel) {
  const to = store.now();
  const from = to - windowMs;
  const requests = store.requestsBetween(from, to + 1);
  const ai = store.aiBetween(from, to + 1);

  const services = [...groupBy(requests, (e) => e.service)]
    .map(([service, events]) => ({ service, ...requestStats(events, windowMs) }))
    .sort((a, b) => b.total - a.total || a.service.localeCompare(b.service));

  const topPaths = [...groupBy(requests, (e) => `${e.method} ${e.path}`)]
    .map(([, events]) => ({
      method: events[0].method,
      path: events[0].path,
      service: events[0].service,
      total: events.length,
      errors: events.filter((e) => e.status >= 500).length,
      avgLatencyMs: average(events.map((e) => e.durationMs)),
    }))
    .sort((a, b) => b.total - a.total || a.path.localeCompare(b.path))
    .slice(0, 10);

  const chains = [...groupBy(ai, (e) => e.chain)]
    .map(([chain, events]) => ({ chain, ...aiStats(events) }))
    .sort((a, b) => b.total - a.total || a.chain.localeCompare(b.chain));

  return {
    window: windowLabel,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    requests: requestStats(requests, windowMs),
    services,
    topPaths,
    ai: { ...aiStats(ai), chains },
  };
}

/** One point per bucket, oldest first, ending with the bucket that contains "now" */
function timeseries(store, windowMs, bucketMs, labels) {
  const now = store.now();
  const end = Math.floor(now / bucketMs) * bucketMs + bucketMs;   // buckets line up on the clock
  const start = end - windowMs;
  const n = windowMs / bucketMs;

  const reqBuckets = Array.from({ length: n }, () => []);
  const aiBuckets = Array.from({ length: n }, () => []);
  for (const e of store.requestsBetween(start, end)) reqBuckets[Math.floor((e.time - start) / bucketMs)].push(e);
  for (const e of store.aiBetween(start, end)) aiBuckets[Math.floor((e.time - start) / bucketMs)].push(e);

  const points = reqBuckets.map((events, i) => {
    const durations = events.map((e) => e.durationMs);
    const aiEvents = aiBuckets[i];
    return {
      time: new Date(start + i * bucketMs).toISOString(),
      requests: events.length,
      errors: events.filter((e) => e.status >= 500).length,
      clientErrors: events.filter((e) => e.status >= 400 && e.status < 500).length,
      avgLatencyMs: average(durations),
      p95LatencyMs: percentile(durations, 95),
      aiRequests: aiEvents.length,
      aiFailures: aiEvents.filter((e) => !e.ok).length,
      aiTokens: sum(aiEvents.map((e) => e.promptTokens + e.completionTokens)),
    };
  });

  return {
    window: labels.window,
    bucket: labels.bucket,
    from: new Date(start).toISOString(),
    to: new Date(end).toISOString(),
    points,
  };
}

module.exports = { summary, timeseries, percentile };
