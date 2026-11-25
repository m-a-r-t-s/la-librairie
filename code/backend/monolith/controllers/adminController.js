// Admin controller: shelf moderation for admins (routes/admin.js).
// req.user is the admin, from the JWT. Every rename and delete is recorded in the moderation
// log (helpers/moderationLog.js): the console always, and MongoDB Atlas when MONGODB_URI is set.
const adminService = require('../services/adminService');
const moderationLog = require('../helpers/moderationLog');
const { asyncHandler, ApiError } = require('../helpers/errors');
const { parseId, parseShelfBody } = require('../helpers/bookshelfValidation');

const MAX_SEARCH = 100;

// Optional ?limit= : a whole number from 1 to max
function parseLimit(value, fallback, max, problems) {
  if (value === undefined) return fallback;
  const limit = Number(value);
  if (!/^\d+$/.test(String(value)) || limit < 1 || limit > max) {
    problems.push(`limit must be a whole number from 1 to ${max}`);
  }
  return limit;
}

// ?search= (optional, 1-100 characters) and ?limit= (1-100, default 50)
function parseListQuery(query) {
  const problems = [];
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length > MAX_SEARCH) problems.push(`search must be at most ${MAX_SEARCH} characters`);
  const limit = parseLimit(query.limit, 50, 100, problems);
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
  await moderationLog.record({ action: 'RENAME', shelfId, owner: shelf.owner, newName: name, admin: req.user.username });
  res.json(shelf);
});

// DELETE /api/admin/shelves/:shelfId (its entries are deleted with it)
const deleteShelf = asyncHandler(async (req, res) => {
  const shelfId = parseId(req.params.shelfId, 'shelfId');
  const shelf = await adminService.deleteAnyShelf(shelfId);
  await moderationLog.record({ action: 'DELETE', shelfId, owner: shelf.owner, shelfName: shelf.name, admin: req.user.username });
  res.status(204).end();
});

// GET /api/admin/moderation-log?limit=  (newest first, default 20, at most 100)
const getModerationLog = asyncHandler(async (req, res) => {
  const problems = [];
  const limit = parseLimit(req.query.limit, 20, 100, problems);
  if (problems.length) throw new ApiError(400, 'Invalid query parameters', problems);
  let entries;
  try {
    entries = await moderationLog.list(limit);
  } catch (err) {
    console.warn(`[moderation] could not read the moderation log: ${err.message}`);
    throw new ApiError(503, 'The moderation log is unavailable. Please try again later.');
  }
  // Not configured (no MONGODB_URI): moderation still works, but nothing is stored
  if (entries === null) return res.json({ stored: false, entries: [] });
  res.json({ stored: true, entries });
});

module.exports = { listShelves, renameShelf, deleteShelf, getModerationLog };
