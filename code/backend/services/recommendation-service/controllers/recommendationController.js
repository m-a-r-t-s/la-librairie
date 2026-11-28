// Recommendation controller: HTTP requests and responses. The user always comes from the
// token (req.user, set by requireAuth), never from the request.
const recommendations = require('../services/recommendationService');
const { asyncHandler } = require('../helpers/errors');
const { parseCreateBody } = require('../helpers/validation');

// POST /internal/recommendations (ai-service only; the gateway never routes /internal/*)
const createRecommendations = asyncHandler(async (req, res) => {
  const input = parseCreateBody(req.body);
  const saved = await recommendations.createRecommendations(req.user.id, input);
  res.status(201).json({ recommendations: saved });
});

module.exports = { createRecommendations };
