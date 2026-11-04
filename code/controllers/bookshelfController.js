// Bookshelf controller:
// handles HTTP requests and responses for shelves and shelf entries.
const bookshelfService = require('../services/bookshelfService');
const { asyncHandler } = require('../helpers/errors');
const { parseId, parseAddBookBody } = require('../helpers/bookshelfValidation');

// POST /api/shelves/:shelfId/books
const addBookToShelf = asyncHandler(async (req, res) => {
  // Validate the body first, then the shelf (same order as the activity diagram)
  const input = parseAddBookBody(req.body);
  const shelfId = parseId(req.params.shelfId, 'shelfId');

  const entry = await bookshelfService.addBookToShelf(shelfId, input);
  res.location(`/api/shelves/${shelfId}/books/${entry.workId}`);
  res.status(201).json(entry);
});

module.exports = { addBookToShelf };
