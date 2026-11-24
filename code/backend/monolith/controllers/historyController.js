// History controller:
// handles HTTP requests and responses for a user's reading history.
const historyService = require('../services/historyService');
const { asyncHandler, ApiError } = require('../helpers/errors');
const { parseId } = require('../helpers/bookshelfValidation');
const { parseHistoryQuery } = require('../helpers/historyValidation');

// GET /api/users/:userId/history?status=&minRating=&subject=&excludeShelved=
// req.user comes from the JWT (routes/history.js). Another user's history answers exactly like
// a user that does not exist (404), so the API never reveals which user IDs exist.
const getUserHistory = asyncHandler(async (req, res) => {
  const userId = parseId(req.params.userId, 'userId');
  if (req.user.role !== 'admin' && req.user.id !== userId) {
    throw new ApiError(404, `No user found with ID ${userId}`);
  }
  const filters = parseHistoryQuery(req.query);

  const { entries, excludeWorkIds } = await historyService.getUserHistory(userId, filters);
  res.set('X-Total-Count', String(entries.length));
  res.status(200).json({
    userId,
    filters,
    count: entries.length,
    entries,
    ...(excludeWorkIds && { excludeWorkIds }),
  });
});

module.exports = { getUserHistory };
