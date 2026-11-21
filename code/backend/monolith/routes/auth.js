// Auth routes, mounted at /api/auth
const express = require('express');
const auth = require('../controllers/authController');
const { requireAuth } = require('../helpers/jwtAuth');

const router = express.Router();

router.post('/register', auth.register);
router.post('/login', auth.login);
router.get('/me', requireAuth(), auth.me);

module.exports = router;
