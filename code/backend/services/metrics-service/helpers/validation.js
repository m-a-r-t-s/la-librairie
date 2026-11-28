// Validation for the Metrics service. Each parser throws ApiError(400) with every problem listed.
const { ApiError } = require('./errors');

const MAX_TEXT = 200;
const MAX_SKEW_MS = 5 * 60 * 1000;   // a sender's clock may be a little off; beyond that, use ours

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim() !== '' && v.length <= MAX_TEXT;
const count = (v) => Number.isFinite(v) && v >= 0;

// The event's time in ms: the sender's timestamp when it's believable, otherwise "now"
function eventTime(timestamp, now) {
  const t = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
  return Number.isFinite(t) && Math.abs(t - now) <= MAX_SKEW_MS ? t : now;
}

function requireBody(body) {
  if (!isObject(body)) throw new ApiError(400, 'Request body must be a JSON object');
}

/** POST /internal/metrics/requests { requestId, service, method, path, status, durationMs, timestamp } */
function parseRequestEvent(body, now) {
  requireBody(body);
  const problems = [];
  if (!text(body.service)) problems.push('service must be a non-empty string');
  if (!text(body.method)) problems.push('method must be a non-empty string');
  if (!text(body.path)) problems.push('path must be a non-empty string');
  if (!Number.isInteger(body.status) || body.status < 100 || body.status > 599) problems.push('status must be an HTTP status code (100-599)');
  if (!count(body.durationMs)) problems.push('durationMs must be a number >= 0');
  if (body.requestId !== undefined && typeof body.requestId !== 'string') problems.push('requestId must be a string');
  if (problems.length) throw new ApiError(400, 'Invalid request event', problems);

  return {
    time: eventTime(body.timestamp, now),
    service: body.service.trim(),
    method: body.method.trim().toUpperCase(),
    path: body.path.trim(),
    status: body.status,
    durationMs: body.durationMs,
  };
}

/** POST /internal/metrics/ai { chain, model, mock, ok, durationMs, promptTokens, completionTokens, timestamp } */
function parseAiEvent(body, now) {
  requireBody(body);
  const problems = [];
  if (!text(body.chain)) problems.push('chain must be a non-empty string');
  if (body.model !== undefined && body.model !== null && typeof body.model !== 'string') problems.push('model must be a string or null');
  if (typeof body.mock !== 'boolean') problems.push('mock must be true or false');
  if (typeof body.ok !== 'boolean') problems.push('ok must be true or false');
  if (!count(body.durationMs)) problems.push('durationMs must be a number >= 0');
  for (const field of ['promptTokens', 'completionTokens']) {
    if (body[field] !== undefined && body[field] !== null && !count(body[field])) problems.push(`${field} must be a number >= 0`);
  }
  if (problems.length) throw new ApiError(400, 'Invalid AI event', problems);

  return {
    time: eventTime(body.timestamp, now),
    chain: body.chain.trim(),
    model: body.model || null,
    mock: body.mock,
    ok: body.ok,
    durationMs: body.durationMs,
    promptTokens: body.promptTokens || 0,
    completionTokens: body.completionTokens || 0,
  };
}

// "30s", "15m", "1h" -> milliseconds
const UNITS = { s: 1000, m: 60_000, h: 3_600_000 };
function parseDuration(value, name, { min, max, fallback }, problems) {
  if (value === undefined) return fallback;
  const match = typeof value === 'string' && value.match(/^(\d{1,4})([smh])$/);
  const ms = match ? Number(match[1]) * UNITS[match[2]] : NaN;
  if (!(ms >= min && ms <= max)) {
    problems.push(`${name} must look like 30s, 15m or 1h, between ${label(min)} and ${label(max)}`);
    return fallback;
  }
  return ms;
}
const label = (ms) => (ms % 3_600_000 === 0 ? `${ms / 3_600_000}h` : ms % 60_000 === 0 ? `${ms / 60_000}m` : `${ms / 1000}s`);

function rejectUnknown(query, allowed) {
  const unknown = Object.keys(query).filter((k) => !allowed.includes(k));
  if (unknown.length) {
    throw new ApiError(400, `Unknown query parameter(s): ${unknown.join(', ')}`, [`Allowed parameters: ${allowed.join(', ')}`]);
  }
  const repeated = allowed.filter((k) => Array.isArray(query[k]));
  if (repeated.length) throw new ApiError(400, `Each query parameter may appear only once: ${repeated.join(', ')}`);
}

const WINDOW = { min: 60_000, max: 3_600_000, fallback: 15 * 60_000 };   // 1m to 1h, default 15m
const MAX_POINTS = 360;

/** GET /api/metrics/summary?window=15m */
function parseSummaryQuery(query) {
  rejectUnknown(query, ['window']);
  const problems = [];
  const windowMs = parseDuration(query.window, 'window', WINDOW, problems);
  if (problems.length) throw new ApiError(400, 'Invalid query parameters', problems);
  return { windowMs };
}

/** GET /api/metrics/timeseries?window=15m&bucket=10s */
function parseTimeseriesQuery(query) {
  rejectUnknown(query, ['window', 'bucket']);
  const problems = [];
  const windowMs = parseDuration(query.window, 'window', WINDOW, problems);
  const bucketMs = parseDuration(query.bucket, 'bucket', { min: 1000, max: 600_000, fallback: 10_000 }, problems);
  if (!problems.length && windowMs % bucketMs !== 0) problems.push('window must be a whole number of buckets');
  if (!problems.length && windowMs / bucketMs > MAX_POINTS) problems.push(`window / bucket must be at most ${MAX_POINTS} points`);
  if (problems.length) throw new ApiError(400, 'Invalid query parameters', problems);
  return { windowMs, bucketMs };
}

module.exports = { parseRequestEvent, parseAiEvent, parseSummaryQuery, parseTimeseriesQuery, label };
