// Catalog controller:
// handles HTTP requests and responses for /api/books.
const catalogService = require('../services/catalogService');
const { ApiError, asyncHandler } = require('../helpers/errors');
const { parseSearchQuery, validateWorkId } = require('../helpers/catalogValidation');

// GET /api/books/search?q=&author=&subject=&limit=
const searchBooks = asyncHandler(async (req, res) => {
  const params = parseSearchQuery(req.query);
  const results = await catalogService.searchBooks(params);
  res.set('X-Total-Count', String(results.length));
  res.status(200).json({ query: params, count: results.length, results });
});

// GET /api/books/:workId
const getBook = asyncHandler(async (req, res) => {
  const { workId } = req.params;
  validateWorkId(workId);

  const details = await catalogService.getWorkDetails(workId);
  if (!details) throw new ApiError(404, `No Open Library work found with ID ${workId}`);

  res.set('X-Cache', details.source === 'cache' ? 'HIT' : 'MISS');   // custom header: served from cache?
  res.status(200).json(details.book);
});

module.exports = { searchBooks, getBook };