// Metrics service tests: npm test (no database or other services needed)
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-at-least-32-characters';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { createApp } = require('../app');
const { createStore } = require('../store');
const { percentile } = require('../aggregate');

const token = (role) => jwt.sign({ sub: role === 'admin' ? '2' : '1', username: role, role },
  process.env.JWT_SECRET, { algorithm: 'HS256', issuer: 'la-librairie', expiresIn: '1h' });

// Starts the app on a random port with a controllable clock
async function start(now = Date.parse('2026-11-26T12:00:05Z')) {
  const clock = { now };
  const store = createStore({ now: () => clock.now });
  const server = createApp(store).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const call = async (path, { method = 'GET', body, auth } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(auth && { Authorization: `Bearer ${token(auth)}` }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { call, clock, close: () => { server.close(); server.closeAllConnections(); } };
}

const request = (over = {}) => ({ requestId: 'r1', service: 'catalog-service', method: 'GET', path: '/api/books/search', status: 200, durationMs: 40, ...over });
const ai = (over = {}) => ({ chain: 'concierge', model: 'llama', mock: false, ok: true, durationMs: 2000, promptTokens: 100, completionTokens: 50, ...over });

test('health answers 200', async () => {
  const { call, close } = await start();
  const res = await call('/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  close();
});

test('ingestion accepts valid events and rejects invalid ones with details', async () => {
  const { call, close } = await start();
  assert.equal((await call('/internal/metrics/requests', { method: 'POST', body: request() })).status, 202);
  assert.equal((await call('/internal/metrics/ai', { method: 'POST', body: ai() })).status, 202);

  const bad = await call('/internal/metrics/requests', { method: 'POST', body: { service: '', status: 99, durationMs: -1 } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.details.length >= 4);

  const badAi = await call('/internal/metrics/ai', { method: 'POST', body: { chain: 'x', mock: 'yes', ok: true, durationMs: 1 } });
  assert.equal(badAi.status, 400);
  assert.deepEqual(badAi.body.details, ['mock must be true or false']);
  close();
});

test('dashboard reads need an admin token', async () => {
  const { call, close } = await start();
  assert.equal((await call('/api/metrics/summary')).status, 401);
  assert.equal((await call('/api/metrics/summary', { auth: 'user' })).status, 403);
  assert.equal((await call('/api/metrics/summary', { auth: 'admin' })).status, 200);
  assert.equal((await call('/api/metrics/timeseries', { auth: 'user' })).status, 403);
  close();
});

test('summary counts requests, errors, latency and AI usage per service and chain', async () => {
  const { call, close } = await start();
  const post = (path, body) => call(path, { method: 'POST', body });
  await post('/internal/metrics/requests', request({ durationMs: 10 }));
  await post('/internal/metrics/requests', request({ durationMs: 30 }));
  await post('/internal/metrics/requests', request({ status: 503, durationMs: 100 }));
  await post('/internal/metrics/requests', request({ service: 'monolith', path: '/api/shelves', status: 404, durationMs: 5 }));
  await post('/internal/metrics/ai', ai());
  await post('/internal/metrics/ai', ai({ chain: 'reading-year', mock: true, ok: false, promptTokens: 0, completionTokens: 0, durationMs: 500 }));

  const { status, body } = await call('/api/metrics/summary?window=15m', { auth: 'admin' });
  assert.equal(status, 200);
  assert.equal(body.window, '15m');
  assert.deepEqual(
    { total: body.requests.total, errors: body.requests.errors, clientErrors: body.requests.clientErrors, errorRate: body.requests.errorRate },
    { total: 4, errors: 1, clientErrors: 1, errorRate: 0.25 },
  );
  assert.equal(body.requests.avgLatencyMs, 36.3);
  assert.equal(body.requests.p95LatencyMs, 100);
  assert.deepEqual(body.services.map((s) => [s.service, s.total, s.errors]), [['catalog-service', 3, 1], ['monolith', 1, 0]]);
  assert.equal(body.topPaths[0].path, '/api/books/search');
  assert.deepEqual(
    { total: body.ai.total, failures: body.ai.failures, live: body.ai.live, mock: body.ai.mock, totalTokens: body.ai.totalTokens },
    { total: 2, failures: 1, live: 1, mock: 1, totalTokens: 150 },
  );
  assert.deepEqual(body.ai.chains.map((c) => c.chain).sort(), ['concierge', 'reading-year']);
  close();
});

test('events older than the window are left out, and bad clocks fall back to ours', async () => {
  const { call, clock, close } = await start();
  const t0 = clock.now;
  await call('/internal/metrics/requests', { method: 'POST', body: request({ timestamp: new Date(t0 - 2 * 60_000).toISOString() }) });
  await call('/internal/metrics/requests', { method: 'POST', body: request({ timestamp: '1999-01-01T00:00:00Z' }) }); // -> now
  clock.now = t0 + 2 * 60_000;
  const five = await call('/api/metrics/summary?window=5m', { auth: 'admin' });
  const one = await call('/api/metrics/summary?window=1m', { auth: 'admin' });
  assert.equal(five.body.requests.total, 2);
  assert.equal(one.body.requests.total, 0);
  close();
});

test('timeseries returns one zero-filled point per bucket, lined up on the clock', async () => {
  const { call, clock, close } = await start(Date.parse('2026-11-26T12:00:05Z'));
  await call('/internal/metrics/requests', { method: 'POST', body: request({ timestamp: '2026-11-26T11:59:55Z', durationMs: 20 }) });
  await call('/internal/metrics/requests', { method: 'POST', body: request({ timestamp: '2026-11-26T12:00:01Z', status: 500, durationMs: 60 }) });
  await call('/internal/metrics/ai', { method: 'POST', body: ai({ timestamp: '2026-11-26T12:00:02Z' }) });
  clock.now = Date.parse('2026-11-26T12:00:05Z');

  const { status, body } = await call('/api/metrics/timeseries?window=1m&bucket=10s', { auth: 'admin' });
  assert.equal(status, 200);
  assert.equal(body.points.length, 6);
  assert.equal(body.to, '2026-11-26T12:00:10.000Z');
  const last = body.points.at(-1);
  const prev = body.points.at(-2);
  assert.deepEqual([last.time, last.requests, last.errors, last.aiRequests, last.aiTokens], ['2026-11-26T12:00:00.000Z', 1, 1, 1, 150]);
  assert.deepEqual([prev.time, prev.requests, prev.avgLatencyMs], ['2026-11-26T11:59:50.000Z', 1, 20]);
  assert.deepEqual([body.points[0].requests, body.points[0].avgLatencyMs], [0, null]);
  close();
});

test('query parameters are validated', async () => {
  const { call, close } = await start();
  const get = (q) => call(`/api/metrics/${q}`, { auth: 'admin' });
  assert.equal((await get('summary?window=2h')).status, 400);
  assert.equal((await get('summary?window=abc')).status, 400);
  assert.equal((await get('summary?foo=1')).status, 400);
  assert.equal((await get('timeseries?window=1h&bucket=1s')).status, 400);    // 3600 points
  assert.equal((await get('timeseries?window=1m&bucket=7s')).status, 400);    // not whole buckets
  assert.equal((await get('timeseries?window=1h&bucket=1m')).status, 200);
  close();
});

test('percentile uses the nearest rank', () => {
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([5], 95), 5);
  assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95), 95);
});
