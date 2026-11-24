//
// metrics.js - reports every request to the Metrics service (docs/contracts.md, section 7)
//
// Fire and forget: the gateway never waits for Metrics, and a Metrics outage never
// affects a request. Failures are logged at most once a minute.
//
const METRICS_URL = process.env.METRICS_URL || 'http://localhost:3005';
const ENABLED = process.env.METRICS_ENABLED !== 'false';
const TIMEOUT_MS = 500;

let lastWarning = 0;

/** "/api/shelves/12/books/OL27448W?x=1" -> "/api/shelves/:id/books/:workId", so IDs don't create separate rows. */
function routePattern(path) {
  return path.split('?')[0]
    .replace(/\/OL\d+W(?=\/|$)/g, '/:workId')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

function reportRequest({ requestId, service, method, path, status, durationMs }) {
  if (!ENABLED) return;
  const body = JSON.stringify({
    requestId, service, method, path: routePattern(path), status, durationMs, timestamp: new Date().toISOString(),
  });
  fetch(`${METRICS_URL}/internal/metrics/requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((err) => {
    if (Date.now() - lastWarning > 60_000) {
      lastWarning = Date.now();
      console.warn(`Metrics not reported (${err.name === 'TimeoutError' ? 'timeout' : err.message}); requests are unaffected`);
    }
  });
}

module.exports = { reportRequest, routePattern };
