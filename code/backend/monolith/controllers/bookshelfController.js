// Bookshelf controller:
// handles HTTP requests and responses for shelves and shelf entries.
// req.user comes from the JWT (requireAuth in routes/bookshelf.js).
const bookshelfService = require('../services/bookshelfService');
const { asyncHandler } = require('../helpers/errors');
const {
  parseId, parseWorkIdParam, parseAddBookBody, parseShelfBody, parseUpdateEntryBody,
} = require('../helpers/bookshelfValidation');

// GET /api/shelves
const listShelves = asyncHandler(async (req, res) => {
  res.json({ shelves: await bookshelfService.listShelves(req.user.id) });
});

// POST /api/shelves
const createShelf = asyncHandler(async (req, res) => {
  const { name } = parseShelfBody(req.body);
  const shelf = await bookshelfService.createShelf(req.user.id, name);
  res.location(`/api/shelves/${shelf.id}`);
  res.status(201).json(shelf);
});

// GET /api/shelves/:shelfId
const getShelf = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  res.json(await bookshelfService.getShelf(req.user.id, shelfId));
});

// PATCH /api/shelves/:shelfId
const renameShelf = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  const { name } = parseShelfBody(req.body);
  res.json(await bookshelfService.renameShelf(req.user.id, shelfId, name));
});

// DELETE /api/shelves/:shelfId (its entries are deleted with it)
const deleteShelf = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  await bookshelfService.deleteShelf(req.user.id, shelfId);
  res.status(204).end();
});

// POST /api/shelves/:shelfId/books
const addBookToShelf = asyncHandler(async (req, res) => {
  // Validate the body first, then the shelf (same order as the activity diagram)
  const input = parseAddBookBody(req.body);
  const shelfId = parseId(req.params.shelfId, 'shelfId');

  const entry = await bookshelfService.addBookToShelf(req.user.id, shelfId, input);
  res.location(`/api/shelves/${shelfId}/books/${entry.workId}`);
  res.status(201).json(entry);
});

// PATCH /api/shelves/:shelfId/books/:workId
const updateEntry = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  const workId = parseWorkIdParam(req.params.workId);
  const changes = parseUpdateEntryBody(req.body);
  res.json(await bookshelfService.updateEntry(req.user.id, shelfId, workId, changes));
});

// DELETE /api/shelves/:shelfId/books/:workId
const removeEntry = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  const workId = parseWorkIdParam(req.params.workId);
  await bookshelfService.removeEntry(req.user.id, shelfId, workId);
  res.status(204).end();
});

module.exports = {
  listShelves, createShelf, getShelf, renameShelf, deleteShelf, addBookToShelf, updateEntry, removeEntry,
};
