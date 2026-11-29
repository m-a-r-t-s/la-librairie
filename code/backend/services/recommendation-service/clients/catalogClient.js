// Book details from the Catalog service's batch endpoint (docs/contracts.md, section 5):
// GET /api/books?ids=... -> { books, missing }, at most 50 IDs per call.
//
// Book details are a convenience on top of the user's own data: if the Catalog is down, the
// recommendations are still returned, with book: null, so decisions can always be read and made.
const config = require('../config');

const BATCH_SIZE = 50;

/** Returns a Map of workId -> Book for the IDs the Catalog knows. Never throws. */
async function getBooks(workIds) {
  const unique = [...new Set(workIds)];
  const books = new Map();
  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const ids = unique.slice(i, i + BATCH_SIZE).map(encodeURIComponent).join(',');
    try {
      const response = await fetch(`${config.catalogUrl}/api/books?ids=${ids}`, {
        signal: AbortSignal.timeout(config.upstreamTimeoutMs),
      });
      if (!response.ok) {
        console.error(`Catalog returned ${response.status} for a batch of book details`);
        continue;
      }
      const body = await response.json();
      for (const book of body.books ?? []) books.set(book.workId, book);
    } catch (err) {
      console.error('Catalog request failed:', err.message);
    }
  }
  return books;
}

module.exports = { getBooks };
