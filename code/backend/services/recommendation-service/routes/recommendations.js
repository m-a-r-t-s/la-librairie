// Public routes, mounted at /api/recommendations. The gateway routes them here and checks the
// token; this service checks it again, and every route works on the signed-in user's own data.
const express = require('express');
const controller = require('../controllers/recommendationController');
const { requireAuth } = require('../helpers/jwtAuth');

const router = express.Router();

router.get('/', requireAuth(), controller.listRecommendations);
router.patch('/:id', requireAuth(), controller.decideRecommendation);

module.exports = router;
