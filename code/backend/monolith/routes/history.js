// History routes, mounted at /api
// Needs a token (401 without one). Users can read only their own history; admins can read
// anyone's. The AI service calls this with the user's forwarded token.
const express = require('express');
const history = require('../controllers/historyController');
const { requireAuth } = require('../helpers/jwtAuth');

const router = express.Router();

router.get('/users/:userId/history', requireAuth(), history.getUserHistory);

module.exports = router;
