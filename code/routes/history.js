// History routes, mounted at /api
const express = require('express');
const history = require('../controllers/historyController');

const router = express.Router();

router.get('/users/:userId/history', history.getUserHistory);

module.exports = router;
