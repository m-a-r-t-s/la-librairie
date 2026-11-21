// Register and login request validation
// Each throws an ApiError(400) with a clear message
const { ApiError } = require('./errors');

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;            // scrypt is slow on purpose; cap the input size

function requireObject(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown field(s): ${unknown.join(', ')}`, [`Allowed fields: ${allowed.join(', ')}`]);
  }
}

// POST /api/auth/register { username, email, password }
function parseRegisterBody(body) {
  requireObject(body, ['username', 'email', 'password']);
  const { username, email, password } = body;
  const problems = [];

  if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
    problems.push('username must be 3-30 characters: letters, digits, _ . -');
  }
  if (typeof email !== 'string' || email.length > 254 || !EMAIL_PATTERN.test(email.trim())) {
    problems.push('email must be a valid email address');
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
    problems.push(`password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`);
  }

  if (problems.length) throw new ApiError(400, 'Invalid request body', problems);
  return { username, email: email.trim().toLowerCase(), password };
}

// POST /api/auth/login { login, password } - login is a username or an email
function parseLoginBody(body) {
  requireObject(body, ['login', 'password']);
  const { login, password } = body;
  if (typeof login !== 'string' || !login.trim() || typeof password !== 'string' || !password
      || password.length > MAX_PASSWORD) {
    throw new ApiError(400, 'Invalid request body', ['login (username or email) and password are required']);
  }
  return { login: login.trim(), password };
}

module.exports = { parseRegisterBody, parseLoginBody };
