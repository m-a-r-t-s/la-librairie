// Recommendation controller: HTTP requests and responses. The user always comes from the
// token (req.user, set by requireAuth), never from the request.
const recommendations = require('../services/recommendationService');
const { asyncHandler } = require('../helpers/errors');
const { parseCreateBody, parseListQuery } = require('../helpers/validation');

// GET /api/recommendations?status=proposed
const listRecommendations = asyncHandler(async (req, res) => {
  const filters = parseListQuery(req.query);
  const list = await recommendations.listRecommendations(req.user.id, filters);
  res.set('X-Total-Count', String(list.length));
  res.status(200).json({ recommendations: list });
});

// POST /internal/recommendations (ai-service only; the gateway never routes /internal/*)
const createRecommendations = asyncHandler(async (req, res) => {
  const input = parseCreateBody(req.body);
  const saved = await recommendations.createRecommendations(req.user.id, input);
  res.status(201).json({ recommendations: saved });
});

module.exports = { createRecommendations, listRecommendations };
