// Auth controller: handles HTTP requests and responses for /api/auth
const authService = require('../services/authService');
const { asyncHandler } = require('../helpers/errors');
const { parseRegisterBody, parseLoginBody } = require('../helpers/authValidation');

// POST /api/auth/register
const register = asyncHandler(async (req, res) => {
  const result = await authService.register(parseRegisterBody(req.body));
  res.status(201).json(result);
});

// POST /api/auth/login
const login = asyncHandler(async (req, res) => {
  res.json(await authService.login(parseLoginBody(req.body)));
});

// GET /api/auth/me (requires a token)
const me = asyncHandler(async (req, res) => {
  res.json(await authService.getUser(req.user.id));
});

module.exports = { register, login, me };
