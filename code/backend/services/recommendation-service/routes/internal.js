// Internal routes, mounted at /internal. Called service to service by name
// (http://recommendation-service:3000/internal/...); the gateway never routes /internal/*,
// so browsers can't reach them. They still need the user's forwarded token.
const express = require('express');
const controller = require('../controllers/recommendationController');
const { requireAuth } = require('../helpers/jwtAuth');

const router = express.Router();

router.post('/recommendations', requireAuth(), controller.createRecommendations);

module.exports = router;
