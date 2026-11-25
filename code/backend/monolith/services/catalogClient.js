// The monolith's view of the Catalog service (docs/contracts.md, section 5).
// The Catalog is the only writer of the books table; the monolith only reads it:
//   - bookFromRow(): turns a row with books columns (e.g. from the history join) into a Book
//   - getWorkById(): the books table first; on a miss, asks the Catalog, which fetches the
//     work from Open Library and caches it, so the shelf_entries foreign key holds afterwards
const db = require('../db/pool');
const { ApiError } = require('../helpers/errors');

const CATALOG_URL = (process.env.CATALOG_URL || 'http://localhost:3002').replace(/\/+$/, '');
const TIMEOUT_MS = 8000;   // the Catalog's own worst case is about 6 s (contracts, section 5)

const coverUrl = (coverId) => (coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null);

// A row with books columns -> the normalized Book shape, with coverUrl
const bookFromRow = (row) => ({
  workId: row.work_id,
  title: row.title,
  authors: row.authors,
  coverId: row.cover_id,
  coverUrl: coverUrl(row.cover_id),
  subjects: row.subjects,
  firstPublishYear: row.first_publish_year,
  pageCount: row.page_count,
});

const catalogUnavailable = (message) =>
  new ApiError(503, message || 'The catalog is unavailable. Please try again later.');

// Returns the book, or null if Open Library has no such work.
// After this resolves with a book, that book is in the books table.
async function getWorkById(workId) {
  const { rows } = await db.query('SELECT * FROM books WHERE work_id = $1', [workId]);
  if (rows[0]) return bookFromRow(rows[0]);

  let response;
  try {
    response = await fetch(`${CATALOG_URL}/api/books/${encodeURIComponent(workId)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error('Catalog request failed:', err.message);
    throw catalogUnavailable();
  }

  if (response.status === 404) return null;
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    console.error(`Catalog returned ${response.status} for ${workId}:`, body?.error);
    // Open Library being down reaches us as the Catalog's 503: pass its message on
    throw response.status === 503 ? catalogUnavailable(body?.error) : new ApiError(502, 'The catalog returned an unexpected error');
  }
  return response.json();
}

module.exports = { bookFromRow, getWorkById };
