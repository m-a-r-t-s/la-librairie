// Reading Stats service tests: npm test (a small stand-in monolith; no database needed)
const http = require('node:http');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-at-least-32-characters';
process.env.MONOLITH_TIMEOUT_MS = '300';

const jwt = require('jsonwebtoken');
const token = (id, role = 'user') => jwt.sign({ sub: String(id), username: `u${id}`, role },
  process.env.JWT_SECRET, { algorithm: 'HS256', issuer: 'la-librairie', expiresIn: '1h' });

const YEAR = new Date().getUTCFullYear();
const book = (workId, pageCount, subjects) => ({ workId, title: workId, authors: [], subjects, pageCount });
const entry = (workId, updatedAt, { status = 'read', rating = null, pageCount = 300, subjects = ['Fantasy'], shelfId = 1 } = {}) =>
  ({ shelfId, workId, status, rating, updatedAt, addedAt: updatedAt, book: book(workId, pageCount, subjects) });

// ---------- a stand-in monolith ----------
let monolith;
let monolithMode = 'ok';          // 'ok' | '500' | 'slow' | '401'
let lastMonolithRequest = null;
const HISTORY = {
  1: [
    entry('OL1W', `${YEAR}-02-10T10:00:00Z`, { rating: 5, pageCount: 400, subjects: ['Fantasy', 'Adventure'] }),
    entry('OL2W', `${YEAR}-02-20T10:00:00Z`, { rating: 4, pageCount: null, subjects: ['fantasy', 'Magic'] }),
    entry('OL3W', `${YEAR}-07-01T10:00:00Z`, { rating: null, pageCount: 250, subjects: ['Science fiction'] }),
    // the same book on a second shelf, older: counted once, its rating is ignored (OL1W has one)
    entry('OL1W', `${YEAR}-01-05T10:00:00Z`, { rating: 2, shelfId: 2 }),
    // read last year: not in this year's stats
    entry('OL4W', `${YEAR - 1}-12-31T23:59:59Z`, { rating: 1 }),
  ],
};

before(async () => {
  monolith = http.createServer((req, res) => {
    lastMonolithRequest = { url: req.url, authorization: req.headers.authorization };
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (monolithMode === '500') return send(500, { error: 'boom' });
    if (monolithMode === '401') return send(401, { error: 'Token has expired; please log in again' });
    if (monolithMode === 'slow') return setTimeout(() => send(200, { entries: [] }), 1000);
    const userId = Number(req.url.match(/\/api\/users\/(\d+)\/history/)[1]);
    return send(200, { userId, count: 0, entries: HISTORY[userId] ?? [] });
  }).listen(0);
  await new Promise((r) => monolith.once('listening', r));
  process.env.MONOLITH_URL = `http://localhost:${monolith.address().port}`;
});
after(() => { monolith.close(); monolith.closeAllConnections(); });

async function start() {
  const { createApp } = require('../app');           // after MONOLITH_URL is set
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const call = async (path, { method = 'GET', body, user } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(user && { Authorization: `Bearer ${token(user)}` }) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  return { call, close: () => { server.close(); server.closeAllConnections(); } };
}

test('GET /api/stats/me computes the year from the read history', async () => {
  monolithMode = 'ok';
  const { call, close } = await start();
  const { status, body } = await call(`/api/stats/me?year=${YEAR}`, { user: 1 });
  assert.equal(status, 200);
  assert.equal(body.year, YEAR);
  assert.equal(body.booksRead, 3);
  assert.equal(body.pagesRead, 650);                 // 400 + 250 (OL2W has no page count)
  assert.equal(body.averageRating, 4.5);             // OL1W 5 (latest entry), OL2W 4
  assert.deepEqual(body.topSubjects[0], { subject: 'Fantasy', count: 2 });   // case-insensitive
  assert.equal(body.topSubjects.length, 4);
  assert.equal(body.monthly.length, 12);
  assert.deepEqual(body.monthly[1], { month: 2, booksRead: 2, pagesRead: 400 });
  assert.deepEqual(body.monthly[6], { month: 7, booksRead: 1, pagesRead: 250 });
  assert.deepEqual(body.monthly[0], { month: 1, booksRead: 0, pagesRead: 0 });  // OL1W's older entry doesn't count

  // the user's own token is forwarded, and only "read" entries are asked for
  assert.equal(lastMonolithRequest.url, '/api/users/1/history?status=read');
  assert.equal(lastMonolithRequest.authorization, `Bearer ${token(1)}`);
  close();
});

test('the default year is this year; an empty history gives zeros and a null rating', async () => {
  monolithMode = 'ok';
  const { call, close } = await start();
  const { status, body } = await call('/api/stats/me', { user: 7 });
  assert.equal(status, 200);
  assert.deepEqual([body.year, body.booksRead, body.pagesRead, body.averageRating, body.topSubjects.length], [YEAR, 0, 0, null, 0]);
  close();
});

test('a token is required and the year is validated', async () => {
  const { call, close } = await start();
  assert.equal((await call('/api/stats/me')).status, 401);
  assert.equal((await call('/api/stats/me?year=1999', { user: 1 })).status, 400);
  assert.equal((await call(`/api/stats/me?year=${YEAR + 1}`, { user: 1 })).status, 400);
  assert.equal((await call('/api/stats/me?year=20x6', { user: 1 })).status, 400);
  assert.equal((await call('/api/stats/me?userId=2', { user: 1 })).status, 400);
  close();
});

test('monolith failures become 502, 503 and 504, and an expired token stays 401', async () => {
  const { call, close } = await start();
  monolithMode = '500';
  assert.equal((await call('/api/stats/me', { user: 1 })).status, 502);
  monolithMode = 'slow';
  assert.equal((await call('/api/stats/me', { user: 1 })).status, 504);
  monolithMode = '401';
  assert.equal((await call('/api/stats/me', { user: 1 })).status, 401);
  monolithMode = 'ok';
  const saved = process.env.MONOLITH_URL;
  close();

  // a monolith that isn't there at all -> 503 (fresh module so it reads the new URL)
  delete require.cache[require.resolve('../monolithClient')];
  delete require.cache[require.resolve('../app')];
  process.env.MONOLITH_URL = 'http://localhost:1';
  const down = await start();
  assert.equal((await down.call('/api/stats/me', { user: 1 })).status, 503);
  down.close();
  process.env.MONOLITH_URL = saved;
  delete require.cache[require.resolve('../monolithClient')];
  delete require.cache[require.resolve('../app')];
});

test('My Reading Year: 404 until saved, then returned per user and year', async () => {
  const { call, close } = await start();
  const result = { year: YEAR, stats: { booksRead: 3, pagesRead: 650, averageRating: 4.5 }, headline: 'A year of dragons', mode: 'mock' };

  assert.equal((await call(`/api/stats/me/reading-year?year=${YEAR}`, { user: 1 })).status, 404);
  const put = await call(`/api/stats/me/reading-year?year=${YEAR}`, { method: 'PUT', body: result, user: 1 });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body, result);

  const got = await call(`/api/stats/me/reading-year?year=${YEAR}`, { user: 1 });
  assert.deepEqual([got.status, got.body.headline], [200, 'A year of dragons']);
  // another user, or another year: nothing saved
  assert.equal((await call(`/api/stats/me/reading-year?year=${YEAR}`, { user: 2 })).status, 404);
  assert.equal((await call(`/api/stats/me/reading-year?year=${YEAR - 1}`, { user: 1 })).status, 404);

  // the body's year must match the query's; the body must be an object
  assert.equal((await call(`/api/stats/me/reading-year?year=${YEAR}`, { method: 'PUT', body: { year: 2001 }, user: 1 })).status, 400);
  assert.equal((await call(`/api/stats/me/reading-year?year=${YEAR}`, { method: 'PUT', body: [1, 2], user: 1 })).status, 400);
  assert.equal((await call(`/api/stats/me/reading-year?year=${YEAR}`, { method: 'PUT', body: result })).status, 401);
  close();
});

test('health answers 200 without a token', async () => {
  const { call, close } = await start();
  const res = await call('/health');
  assert.deepEqual([res.status, res.body.status], [200, 'ok']);
  close();
});
