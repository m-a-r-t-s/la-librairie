// metrics.js - reports one AI usage event per chain to the Metrics service (docs/contracts.md, section 7)
//
// Fire and forget, like the gateway's reporter: a chain never waits for Metrics, and a Metrics
// outage never affects an answer. After a failed report, reporting pauses for BACKOFF_MS, so an
// unreachable Metrics service can't tie up DNS lookups; failures are logged at most once a minute.
const config = require('../config');

const TIMEOUT_MS = 500;
const BACKOFF_MS = Number(process.env.METRICS_BACKOFF_MS) || 30_000;

let lastWarning = 0;
let pausedUntil = 0;

function warn(reason) {
  if (Date.now() - lastWarning < 60_000) return;
  lastWarning = Date.now();
  console.warn(`AI usage not reported (${reason}); answers are unaffected`);
}

/** POST /internal/metrics/ai { chain, model, mock, ok, durationMs, promptTokens, completionTokens, timestamp } */
function reportAiUsage({ chain, model, mock, ok, durationMs, promptTokens = 0, completionTokens = 0 }) {
  if (!config.metricsEnabled || Date.now() < pausedUntil) return;
  const body = JSON.stringify({
    chain, model, mock, ok, durationMs, promptTokens, completionTokens, timestamp: new Date().toISOString(),
  });
  // /internal/*: called by service name, never routed by the gateway
  fetch(`${config.metricsUrl}/internal/metrics/ai`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).then((res) => {
    // Metrics answered but refused the event (e.g. 400): a bug to log, not an outage to pause for
    if (!res.ok) warn(`Metrics returned ${res.status}`);
  }).catch((err) => {
    pausedUntil = Date.now() + BACKOFF_MS;
    warn(err.name === 'TimeoutError' ? 'timeout' : err.message);
  });
}

module.exports = { reportAiUsage };
