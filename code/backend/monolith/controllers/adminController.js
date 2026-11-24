// Admin controller: shelf moderation for admins (routes/admin.js).
// req.user is the admin, from the JWT. Every change is logged with the admin's username.
const adminService = require('../services/adminService');
const { asyncHandler, ApiError } = require('../helpers/errors');
const { parseId, parseShelfBody } = require('../helpers/bookshelfValidation');

const MAX_SEARCH = 100;

// ?search= (optional, 1-100 characters) and ?limit= (1-100, default 50)
function parseListQuery(query) {
  const problems = [];
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length > MAX_SEARCH) problems.push(`search must be at most ${MAX_SEARCH} characters`);

  let limit = 50;
  if (query.limit !== undefined) {
    limit = Number(query.limit);
    if (!/^\d+$/.test(String(query.limit)) || limit < 1 || limit > 100) problems.push('limit must be a whole number from 1 to 100');
  }
  if (problems.length) throw new ApiError(400, 'Invalid query parameters', problems);
  return { search: search || null, limit };
}

// GET /api/admin/shelves?search=&limit=
const listShelves = asyncHandler(async (req, res) => {
  res.json({ shelves: await adminService.listAllShelves(parseListQuery(req.query)) });
});

// PATCH /api/admin/shelves/:shelfId  { name }
const renameShelf = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  const { name } = parseShelfBody(req.body);
  const shelf = await adminService.renameAnyShelf(shelfId, name);
  console.info(`[moderation] ${req.user.username} renamed shelf ${shelfId} (owner: ${shelf.owner}) to "${name}"`);
  res.json(shelf);
});

// DELETE /api/admin/shelves/:shelfId (its entries are deleted with it)
const deleteShelf = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  const shelf = await adminService.deleteAnyShelf(shelfId);
  console.info(`[moderation] ${req.user.username} deleted shelf ${shelfId} "${shelf.name}" (owner: ${shelf.owner})`);
  res.status(204).end();
});

module.exports = { listShelves, renameShelf, deleteShelf };
