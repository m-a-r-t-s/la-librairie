// Catalog timeouts, retries and fallbacks (docs/contracts.md, section 5): npm test
// Uses a stand-in for Open Library, Google Books and Wikipedia, and an in-memory books table,
// so it needs neither the internet nor a database.
const http = require('node:http');
const path = require('node:path');
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// ---------- in-memory stand-in for db/pool (only the queries the Catalog makes) ----------
const books = new Map();
const fakeDb = {
  async query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT * FROM books WHERE work_id = $1')) return { rows: books.has(params[0]) ? [books.get(params[0])] : [] };
    if (q.startsWith('SELECT * FROM books WHERE work_id = ANY')) return { rows: params[0].filter((id) => books.has(id)).map((id) => books.get(id)) };
    if (q.startsWith('SELECT * FROM books WHERE lower(title) = ANY')) return { rows: [...books.values()].filter((b) => params[0].includes(b.title.toLowerCase())) };
    if (q.startsWith('INSERT INTO books')) {
      const [work_id, title, authors, cover_id, subjects, first_publish_year, page_count] = params;
      const old = books.get(work_id);
      books.set(work_id, { work_id, title, authors, cover_id, subjects: JSON.parse(subjects), first_publish_year, page_count: page_count ?? old?.page_count ?? null });
      return { rows: [] };
    }
    if (q.startsWith('UPDATE books SET page_count')) {
      const row = books.get(params[0]);
      if (row && row.page_count == null) row.page_count = params[1];
      return { rows: [] };
    }
    throw new Error(`fake db: unexpected query ${q}`);
  },
};
require.cache[path.join(__dirname, '..', 'db', 'pool.js')] = { id: 'pool', filename: 'pool', loaded: true, exports: fakeDb };

// ---------- stand-in external APIs ----------
// behavior[api] = 'ok' | '500' | 'slow' | '500-then-ok'
const behavior = {};
const hits = { ol: 0, gb: 0, wiki: 0 };
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

const OL = {
  '/search.json': { docs: [{ key: '/works/OL27448W', title: 'The Lord of the Rings', author_name: ['J.R.R. Tolkien'], cover_i: 1, first_publish_year: 1954, subject: ['Fantasy'], number_of_pages_median: 1178 }] },
  '/works/OL45804W.json': { key: '/works/OL45804W', title: 'Fantastic Mr Fox', authors: [{ author: { key: '/authors/OL34184A' } }], covers: [6498519],
    description: { value: 'A fox outwits three farmers.\r\n\r\n----------\r\nSee also: [Wikipedia][1]\r\n\r\n[1]: https://example.org' } },
  '/works/OL1W.json': { key: '/works/OL1W', title: 'Dune', authors: [{ author: { key: '/authors/OL2A' } }] },   // no description
  '/works/OL3W.json': { key: '/works/OL3W', title: 'Children of Dune', authors: [{ author: { key: '/authors/OL2A' } }] },
  '/authors/OL34184A.json': { name: 'Roald Dahl' },
  '/authors/OL2A.json': { name: 'Frank Herbert' },
};
const GB_VOLUMES = [
  { volumeInfo: { title: 'Dune', authors: ['Frank Herbert'], publishedDate: '1965-08-01', pageCount: 412, description: '<p>A desert planet.</p>', categories: ['Fiction'], imageLinks: { thumbnail: 'http://books.google.com/x.jpg' } } },
  { volumeInfo: { title: 'Dune Messiah', authors: ['Frank Herbert'], publishedDate: '1969', pageCount: 256 } },
  { volumeInfo: { title: 'The Hobbit', authors: ['J. R. R. Tolkien'], publishedDate: '1937' } },
];
const WIKI = {
  Roald_Dahl: { type: 'standard', title: 'Roald Dahl', description: 'British author (1916–1990)', extract: 'Roald Dahl was a British author of popular children\'s literature.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Roald_Dahl' } } },
  Frank_Herbert: { type: 'standard', title: 'Frank Herbert', description: 'American science fiction author', extract: 'Franklin Patrick Herbert Jr. was an American science fiction author.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Frank_Herbert' } } },
};

let server;
before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const api = url.pathname.split('/')[1];
    const rest = url.pathname.slice(api.length + 1);
    hits[api] += 1;
    const mode = behavior[api] ?? 'ok';
    if (mode === '500' || (mode === '500-then-ok' && hits[api] === 1)) return json(res, 500, {});
    if (mode === 'slow') return setTimeout(() => json(res, 200, {}), 8000);   // longer than any timeout
    if (api === 'ol' && rest === '/works/OL888W.json') return setTimeout(() => json(res, 200, {}), 8000);   // one slow book
    if (api === 'ol') return OL[rest] ? json(res, 200, OL[rest]) : json(res, 404, {});
    if (api === 'gb') return json(res, 200, { items: GB_VOLUMES });
    if (api === 'wiki') { const page = WIKI[decodeURIComponent(rest.replace('/page/summary/', ''))]; return page ? json(res, 200, page) : json(res, 404, {}); }
    return json(res, 404, {});
  }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  process.env.OPEN_LIBRARY_URL = `${base}/ol`;
  process.env.GOOGLE_BOOKS_URL = `${base}/gb`;
  process.env.WIKIPEDIA_URL = `${base}/wiki`;
});
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(() => { books.clear(); Object.keys(behavior).forEach((k) => delete behavior[k]); Object.keys(hits).forEach((k) => { hits[k] = 0; }); });

const service = () => require('../services/catalogService');   // loaded after the URLs are set
const quiet = () => { const e = console.error; const w = console.warn; console.error = () => {}; console.warn = () => {}; return () => { console.error = e; console.warn = w; }; };

test('search uses Open Library when it answers', async () => {
  const { results, source } = await service().searchBooks({ q: 'rings', limit: 5 });
  assert.equal(source, 'openlibrary');
  assert.equal(results[0].workId, 'OL27448W');
  assert.equal(hits.gb, 0);
  assert.ok(books.has('OL27448W'));                      // cached
});

test('Open Library is retried once on a 5xx', async () => {
  behavior.ol = '500-then-ok';
  const restore = quiet();
  const { source } = await service().searchBooks({ q: 'rings', limit: 5 });
  restore();
  assert.equal(source, 'openlibrary');
  assert.equal(hits.ol, 2);
});

test('when Open Library is down, search falls back to Google Books', async () => {
  behavior.ol = '500';
  // a book we already have keeps its work ID; the others come back without one
  books.set('OL1W', { work_id: 'OL1W', title: 'Dune', authors: ['Frank Herbert'], cover_id: 5, subjects: ['Science fiction'], first_publish_year: 1965, page_count: null });
  const restore = quiet();
  const { results, source } = await service().searchBooks({ q: 'dune', limit: 5 });
  restore();
  assert.equal(source, 'googlebooks');
  assert.equal(hits.ol, 2);                              // tried twice first
  assert.deepEqual(results.map((b) => [b.title, b.workId]), [['Dune', 'OL1W'], ['Dune Messiah', null], ['The Hobbit', null]]);
  assert.equal(results[1].pageCount, 256);
  assert.equal(results[1].coverId, null);
  assert.equal('description' in results[1], false);      // search results have no description
});

test('a timeout is not retried, and the fallback still answers (about 6 s)', async () => {
  behavior.ol = 'slow';
  const restore = quiet();
  const started = Date.now();
  const { source } = await service().searchBooks({ q: 'dune', limit: 5 });
  restore();
  const took = Date.now() - started;
  assert.equal(source, 'googlebooks');
  assert.equal(hits.ol, 1);
  assert.ok(took >= 5900 && took < 7000, `took ${took} ms`);
});

test('a search never takes more than its 7 s, even when both are slow (504)', async () => {
  behavior.ol = 'slow';
  behavior.gb = 'slow';
  const restore = quiet();
  const started = Date.now();
  await assert.rejects(service().searchBooks({ q: 'dune', limit: 5 }), (err) => err.status === 504);
  restore();
  const took = Date.now() - started;
  assert.equal(hits.gb, 1);                              // Google Books got the time that was left
  assert.ok(took >= 6900 && took < 7500, `took ${took} ms`);
});

test('when both are down, search fails with 502', async () => {
  behavior.ol = '500';
  behavior.gb = '500';
  const restore = quiet();
  await assert.rejects(service().searchBooks({ q: 'dune', limit: 5 }), (err) => err.status === 502);
  restore();
});

test('details add the description (cleaned) and the Wikipedia author summary', async () => {
  const { book, source } = await service().getBookDetails('OL45804W');
  assert.equal(source, 'openlibrary');
  assert.equal(book.title, 'Fantastic Mr Fox');
  assert.equal(book.description, 'A fox outwits three farmers.');
  assert.deepEqual(book.authorSummary, { name: 'Roald Dahl', extract: 'Roald Dahl was a British author of popular children\'s literature.', wikipediaUrl: 'https://en.wikipedia.org/wiki/Roald_Dahl' });
});

test('descriptions drop Open Library\'s "---" section and Markdown', () => {
  const { descriptionOf } = require('../services/openLibraryClient');
  const work = { description: { value: 'The **One Ring** must be destroyed.\r\n\r\n---\r\n\r\n**Contains**\r\n\r\n- The Two Towers\r\n- [Part 2](https://openlibrary.org/works/OL1W)' } };
  assert.equal(descriptionOf(work), 'The One Ring must be destroyed.');
  assert.equal(descriptionOf({ description: 'A [linked](https://x.org) word.' }), 'A linked word.');
  assert.equal(descriptionOf({ description: '   ' }), null);
});

test('details fill a missing description and page count from Google Books, and save the page count', async () => {
  const { book } = await service().getBookDetails('OL1W');
  assert.equal(book.description, 'A desert planet.');
  assert.equal(book.pageCount, 412);                     // from the "Dune" volume, not "Dune Messiah"
  assert.equal(books.get('OL1W').page_count, 412);
  assert.equal(book.authorSummary.name, 'Frank Herbert');
});

test('details still answer when Google Books and Wikipedia fail: the extras are null', async () => {
  behavior.gb = '500';
  behavior.wiki = '500';
  const restore = quiet();
  const { book } = await service().getBookDetails('OL3W');
  restore();
  assert.deepEqual([book.workId, book.title, book.authors], ['OL3W', 'Children of Dune', ['Frank Herbert']]);
  assert.deepEqual([book.description, book.authorSummary, book.pageCount], [null, null, null]);
});

test('Wikipedia is retried once, then gives up with null', async () => {
  const wiki = require('../services/wikipediaClient');
  behavior.wiki = '500';
  const restore = quiet();
  assert.equal(await wiki.authorSummary('Roald Dahl'), null);
  restore();
  assert.equal(hits.wiki, 2);
  assert.equal(await wiki.authorSummary('Nobody Here'), null);   // 404, after the 500s stop
});

test('a non-writer Wikipedia page is not used as the author summary', async () => {
  WIKI.Jane_Footballer = { type: 'standard', title: 'Jane Footballer', description: 'English footballer', extract: 'Jane is a footballer.' };
  const wiki = require('../services/wikipediaClient');
  assert.equal(await wiki.authorSummary('Jane Footballer'), null);
});

test('an unknown work is still a 404 (null), and search results have no extras', async () => {
  assert.equal(await service().getBookDetails('OL999W'), null);
  const { results } = await service().searchBooks({ q: 'rings', limit: 5 });
  assert.equal('authorSummary' in results[0], false);
});

test('details of a book we don\'t have yet need Open Library: a timeout is a 504', async () => {
  behavior.ol = 'slow';
  const restore = quiet();
  await assert.rejects(service().getBookDetails('OL45804W'), (err) => err.status === 504);
  restore();
  assert.equal(hits.ol, 1);
});

test('batch: one slow book is listed as unavailable; the others still come back in time', async () => {
  books.set('OL1W', { work_id: 'OL1W', title: 'Dune', authors: ['Frank Herbert'], cover_id: 5, subjects: [], first_publish_year: 1965, page_count: 412 });
  const restore = quiet();
  const started = Date.now();
  const result = await service().getWorksByIds(['OL1W', 'OL45804W', 'OL888W', 'OL999W']);
  restore();
  const took = Date.now() - started;
  assert.deepEqual(result.books.map((b) => b.workId), ['OL1W', 'OL45804W']);
  assert.deepEqual(result.missing, ['OL999W']);
  assert.deepEqual(result.unavailable, ['OL888W']);
  assert.ok(took < 7000, `took ${took} ms`);           // the batch's 6.5 s budget, under GraphQL's 7 s
});

test('batch: when Open Library is down, uncached books are unavailable, cached ones still load', async () => {
  behavior.ol = '500';
  books.set('OL1W', { work_id: 'OL1W', title: 'Dune', authors: ['Frank Herbert'], cover_id: 5, subjects: [], first_publish_year: 1965, page_count: 412 });
  const restore = quiet();
  const result = await service().getWorksByIds(['OL1W', 'OL45804W']);
  restore();
  assert.deepEqual([result.books.map((b) => b.workId), result.missing, result.unavailable], [['OL1W'], [], ['OL45804W']]);
});
