// History controller:
// handles HTTP requests and responses for a user's reading history.
const historyService = require('../services/historyService');
const { asyncHandler } = require('../helpers/errors');
const { parseId } = require('../helpers/bookshelfValidation');
const { parseHistoryQuery } = require('../helpers/historyValidation');

// GET /api/users/:userId/history?status=&minRating=&subject=&excludeShelved=
const getUserHistory = asyncHandler(async (req, res) => {
  const userId = parseId(req.params.userId, 'userId');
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
