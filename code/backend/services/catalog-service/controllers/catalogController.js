// Catalog controller:
// handles HTTP requests and responses for /api/books.
const catalogService = require('../services/catalogService');
const { ApiError, asyncHandler } = require('../helpers/errors');
const { parseSearchQuery, validateWorkId, parseIdsQuery } = require('../helpers/catalogValidation');

// GET /api/books/search?q=&author=&subject=&limit=
// Falls back to Google Books when Open Library is down (source: "googlebooks"); those results
// have workId null unless the book is already in our cache.
const searchBooks = asyncHandler(async (req, res) => {
  const params = parseSearchQuery(req.query);
  const { results, source } = await catalogService.searchBooks(params);
  res.set('X-Total-Count', String(results.length));
  res.set('X-Source', source);                                        // openlibrary, or googlebooks (fallback)
  res.status(200).json({ query: params, count: results.length, source, results });
});

// GET /api/books/:workId
const getBook = asyncHandler(async (req, res) => {
  const { workId } = req.params;
  validateWorkId(workId);

  const details = await catalogService.getBookDetails(workId);   // with description and authorSummary
  if (!details) throw new ApiError(404, `No Open Library work found with ID ${workId}`);

  res.set('X-Cache', details.source === 'cache' ? 'HIT' : 'MISS');   // custom header: served from cache?
  res.status(200).json(details.book);
});

// GET /api/books?ids=OL27448W,OL82563W (at most 50): many books in one request, e.g. for
// GraphQL's DataLoader. Unknown IDs are listed in "missing", and books Open Library didn't
// return in time in "unavailable", instead of failing the whole request.
const getBooks = asyncHandler(async (req, res) => {
  const ids = parseIdsQuery(req.query);
  const { books, missing, unavailable } = await catalogService.getWorksByIds(ids);
  res.status(200).json({ books, missing, unavailable });
});

module.exports = { searchBooks, getBook, getBooks };