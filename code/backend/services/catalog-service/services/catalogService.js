// Catalog service: normalizes Open Library data and caches it in the books table.
// This service is the only writer of that table. Other services (e.g. the monolith's add-to-shelf)
// call GET /api/books/{workId} instead of Open Library directly.
//
// Fallbacks (docs/contracts.md, section 5):
//   - search: Open Library, then Google Books if Open Library fails
//   - details: the description comes from Open Library, else Google Books; a missing page count is
//     filled in from Google Books (and saved); the author summary comes from Wikipedia. These
//     extras never fail the request: anything that doesn't answer in time is just null.
const db = require('../db/pool');
const openLibrary = require('./openLibraryClient');
const googleBooks = require('./googleBooksClient');
const wikipedia = require('./wikipediaClient');
const { ApiError } = require('../helpers/errors');

const SUBJECT_LIMIT = 10;

const coverUrl = (coverId) => (coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null);
const toWorkId = (key) => (key ? key.replace('/works/', '') : null);
const positiveOrNull = (n) => (Number.isInteger(n) && n > 0 ? n : null);

// ---------- Normalizers: every source becomes the same camelCase shape ----------

const fromSearchDoc = (doc) => ({
  workId: toWorkId(doc.key),
  title: doc.title || 'Untitled',
  authors: doc.author_name ?? [],                         // safe default: empty list
  coverId: doc.cover_i ?? null,                           // safe default: no cover
  subjects: (doc.subject ?? []).slice(0, SUBJECT_LIMIT),
  firstPublishYear: doc.first_publish_year ?? null,
  pageCount: positiveOrNull(doc.number_of_pages_median),
});

const fromWork = (workId, { work, authorNames }) => {
  const year = String(work.first_publish_date ?? '').match(/\d{4}/);
  return {
    workId: toWorkId(work.key) ?? workId,
    title: work.title || 'Untitled',
    authors: authorNames,
    coverId: work.covers?.find((id) => id > 0) ?? null,
    subjects: (work.subjects ?? []).slice(0, SUBJECT_LIMIT),
    firstPublishYear: year ? Number(year[0]) : null,
    pageCount: null,                                      // works don't carry a page count
  };
};

const fromRow = (row) => ({
  workId: row.work_id,
  title: row.title,
  authors: row.authors,
  coverId: row.cover_id,
  subjects: row.subjects,
  firstPublishYear: row.first_publish_year,
  pageCount: row.page_count,
});

const withCoverUrl = (book) => ({ ...book, coverUrl: coverUrl(book.coverId) });

// ---------- Cache ----------

async function cacheBook(book) {
  await db.query(
    `INSERT INTO books (work_id, title, authors, cover_id, subjects, first_publish_year, page_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (work_id) DO UPDATE SET
       title = EXCLUDED.title,
       authors = EXCLUDED.authors,
       cover_id = EXCLUDED.cover_id,
       subjects = EXCLUDED.subjects,
       first_publish_year = EXCLUDED.first_publish_year,
       page_count = COALESCE(EXCLUDED.page_count, books.page_count),
       cached_at = NOW()`,
    [book.workId, book.title, book.authors, book.coverId, JSON.stringify(book.subjects),
     book.firstPublishYear, book.pageCount]
  );
}

// ---------- Public functions ----------

const SEARCH_BUDGET_MS = 7000;             // the whole search, fallback included, stays under 7 s (the AI service allows 8 s)

// Search Open Library, normalize the results, and cache them for later lookups.
// If Open Library fails (after its retry), search Google Books instead, with whatever is left
// of the search's 7 s.
// Returns { results, source: 'openlibrary' | 'googlebooks' }
async function searchBooks({ q, author, subject, limit }) {
  const deadline = Date.now() + SEARCH_BUDGET_MS;
  let docs;
  try {
    docs = await openLibrary.searchWorks({ q, author, subject, limit }, { deadline });
  } catch (err) {
    if (!(err instanceof ApiError) || err.status < 500) throw err;
    console.warn('Open Library search failed; falling back to Google Books');
    return { results: await searchGoogleBooks({ q, author, subject, limit }, deadline), source: 'googlebooks' };
  }
  const books = docs.map(fromSearchDoc).filter((b) => b.workId && /^OL\d+W$/.test(b.workId));

  // Caching is best effort: a cache write failure should not fail the search
  const results = await Promise.allSettled(books.map(cacheBook));
  results.filter((r) => r.status === 'rejected')
    .forEach((r) => console.error('Failed to cache book:', r.reason.message));

  return { results: books.map(withCoverUrl), source: 'openlibrary' };
}

// Google Books results, with Open Library work IDs wherever we can find one without Open Library:
// a result that matches a book in our cache (same title and author) is returned as that cached
// book. The others keep Google's data with workId and coverId null, so they can be shown but
// not added to a shelf until Open Library is back (shelf entries need a work ID).
async function searchGoogleBooks(params, deadline) {
  const volumes = await googleBooks.searchVolumes(params, { deadline });
  if (!volumes.length) return [];

  let cached = [];
  try {
    const titles = [...new Set(volumes.map((v) => v.title.toLowerCase()))];
    ({ rows: cached } = await db.query('SELECT * FROM books WHERE lower(title) = ANY($1)', [titles]));
  } catch (err) {
    console.error('Cache lookup for Google Books results failed:', err.message);
  }

  const seen = new Set();
  const results = [];
  for (const volume of volumes) {
    const row = cached.find((r) => googleBooks.sameBook(volume, { title: r.title, authors: r.authors }));
    if (row) {
      if (seen.has(row.work_id)) continue;            // two editions of the same work: show it once
      seen.add(row.work_id);
      results.push(withCoverUrl(fromRow(row)));
    } else {
      const { description, ...book } = volume;
      results.push({ workId: null, ...book, coverId: null });
    }
  }
  return results;
}

// Look up one work: cache first, then Open Library on a miss
// Returns { book, source: 'cache' | 'openlibrary', work? }, or null if the work doesn't exist
// (work: Open Library's raw record, when it was just fetched)
async function getWorkDetails(workId, { deadline } = {}) {
  const { rows } = await db.query('SELECT * FROM books WHERE work_id = $1', [workId]);
  if (rows[0]) return { book: withCoverUrl(fromRow(rows[0])), source: 'cache' };

  const fetched = await openLibrary.fetchWork(workId, { deadline });
  if (!fetched) return null;

  const book = fromWork(workId, fetched);
  await cacheBook(book);
  return { book: withCoverUrl(book), source: 'openlibrary', work: fetched.work };
}

// ---------- Details only: description, page count and author summary ----------

const DETAILS_BUDGET_MS = 6500;            // the whole details request stays under ~6.5 s (callers allow 7-8 s)
const EXTRAS_TTL_MS = 6 * 60 * 60 * 1000;  // remember extras for 6 hours...
const EXTRAS_RETRY_MS = 60 * 1000;         // ...or 1 minute when a source failed, to try again soon
const EXTRAS_MAX = 2000;
const extrasCache = new Map();             // workId -> { description, authorSummary, pageCount, expires }

async function savePageCount(workId, pageCount) {
  try {
    await db.query('UPDATE books SET page_count = $2 WHERE work_id = $1 AND page_count IS NULL', [workId, pageCount]);
  } catch (err) {
    console.error('Failed to save page count:', err.message);
  }
}

// The details-only fields for a book. Every source is optional: what fails or runs out of time is null.
async function lookUpExtras(book, work, deadline) {
  let failed = false;

  const describe = async () => {
    let description = null;
    let openLibraryWork = work;
    if (!openLibraryWork) {
      openLibraryWork = await openLibrary.fetchWork(book.workId, { deadline }).then((f) => f?.work)
        .catch(() => { failed = true; return null; });
    }
    description = openLibrary.descriptionOf(openLibraryWork);

    let pageCount = null;
    if (!description || book.pageCount == null) {
      const volume = await googleBooks.findVolume(book, { deadline });
      description = description ?? volume?.description ?? null;
      pageCount = volume?.pageCount ?? null;
    }
    return { description, pageCount };
  };

  const [{ description, pageCount }, authorSummary] = await Promise.all([
    describe(),
    wikipedia.authorSummary(book.authors?.[0], { deadline }),
  ]);
  return { description, pageCount, authorSummary, failed: failed || (!description && !authorSummary) };
}

// One book with the details-only fields (GET /api/books/{workId}, contracts section 5):
// { book: Book + { description, authorSummary }, source }, or null if the work doesn't exist
async function getBookDetails(workId) {
  const deadline = Date.now() + DETAILS_BUDGET_MS;
  const details = await getWorkDetails(workId, { deadline });
  if (!details) return null;
  const { book, source, work } = details;

  let extras = extrasCache.get(workId);
  if (!extras || extras.expires < Date.now()) {
    const found = await lookUpExtras(book, work, deadline);
    extras = { ...found, expires: Date.now() + (found.failed ? EXTRAS_RETRY_MS : EXTRAS_TTL_MS) };
    extrasCache.delete(workId);
    extrasCache.set(workId, extras);
    if (extrasCache.size > EXTRAS_MAX) extrasCache.delete(extrasCache.keys().next().value);
    if (book.pageCount == null && extras.pageCount) await savePageCount(workId, extras.pageCount);
  }

  return {
    book: {
      ...book,
      pageCount: book.pageCount ?? extras.pageCount ?? null,
      description: extras.description ?? null,
      authorSummary: extras.authorSummary ?? null,
    },
    source,
  };
}

// Many works at once (GET /api/books?ids=...): one database query for the cached ones,
// then Open Library for the rest (which also caches them).
// Returns { books, missing }, with books in the order the IDs were given.
// The whole batch gets one time budget, so a caller waiting on it (GraphQL allows 7 s) always
// gets an answer, even when Open Library is slow for some of the books.
const BATCH_BUDGET_MS = 6500;

// Many books at once (GET /api/books?ids=...): cached ones from the database, the others from
// Open Library in parallel. One slow or failing book never fails the others:
//   books        found (cached now if they weren't)
//   missing      Open Library has no such work
//   unavailable  Open Library didn't answer in time or failed for that book (try again later)
async function getWorksByIds(workIds) {
  const { rows } = await db.query('SELECT * FROM books WHERE work_id = ANY($1)', [workIds]);
  const byId = new Map(rows.map((row) => [row.work_id, withCoverUrl(fromRow(row))]));

  const deadline = Date.now() + BATCH_BUDGET_MS;
  const uncached = workIds.filter((id) => !byId.has(id));
  const settled = await Promise.allSettled(uncached.map((id) => getWorkDetails(id, { deadline })));

  const missing = [];
  const unavailable = [];
  settled.forEach((result, i) => {
    const id = uncached[i];
    if (result.status === 'fulfilled') {
      if (result.value) byId.set(id, result.value.book); else missing.push(id);
    } else if (result.reason instanceof ApiError && result.reason.status >= 500) {
      unavailable.push(id);                       // Open Library down or too slow for this book
    } else {
      throw result.reason;                        // anything else (e.g. the database) is a real error
    }
  });
  if (unavailable.length) console.warn(`Batch: Open Library unavailable for ${unavailable.join(', ')}`);

  return {
    books: workIds.filter((id) => byId.has(id)).map((id) => byId.get(id)),
    missing,
    unavailable,
  };
}

module.exports = { searchBooks, getWorkDetails, getBookDetails, getWorksByIds };