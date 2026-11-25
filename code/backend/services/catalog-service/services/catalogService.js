// Catalog service: normalizes Open Library data and caches it in the books table.
// This service is the only writer of that table. Other services (e.g. the monolith's add-to-shelf)
// call GET /api/books/{workId} instead of Open Library directly.
const db = require('../db/pool');
const openLibrary = require('./openLibraryClient');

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

// Search Open Library, normalize the results, and cache them for later lookups
async function searchBooks({ q, author, subject, limit }) {
  const docs = await openLibrary.searchWorks({ q, author, subject, limit });
  const books = docs.map(fromSearchDoc).filter((b) => b.workId && /^OL\d+W$/.test(b.workId));

  // Caching is best effort: a cache write failure should not fail the search
  const results = await Promise.allSettled(books.map(cacheBook));
  results.filter((r) => r.status === 'rejected')
    .forEach((r) => console.error('Failed to cache book:', r.reason.message));

  return books.map(withCoverUrl);
}

// Look up one work: cache first, then Open Library on a miss
// Returns { book, source: 'cache' | 'openlibrary' }, or null if the work doesn't exist
async function getWorkDetails(workId) {
  const { rows } = await db.query('SELECT * FROM books WHERE work_id = $1', [workId]);
  if (rows[0]) return { book: withCoverUrl(fromRow(rows[0])), source: 'cache' };

  const fetched = await openLibrary.fetchWork(workId);
  if (!fetched) return null;

  const book = fromWork(workId, fetched);
  await cacheBook(book);
  return { book: withCoverUrl(book), source: 'openlibrary' };
}

// Many works at once (GET /api/books?ids=...): one database query for the cached ones,
// then Open Library for the rest (which also caches them).
// Returns { books, missing }, with books in the order the IDs were given.
async function getWorksByIds(workIds) {
  const { rows } = await db.query('SELECT * FROM books WHERE work_id = ANY($1)', [workIds]);
  const byId = new Map(rows.map((row) => [row.work_id, withCoverUrl(fromRow(row))]));

  const uncached = workIds.filter((id) => !byId.has(id));
  const fetched = await Promise.all(uncached.map((id) => getWorkDetails(id)));
  uncached.forEach((id, i) => { if (fetched[i]) byId.set(id, fetched[i].book); });

  return {
    books: workIds.filter((id) => byId.has(id)).map((id) => byId.get(id)),
    missing: workIds.filter((id) => !byId.has(id)),
  };
}

module.exports = { searchBooks, getWorkDetails, getWorksByIds };