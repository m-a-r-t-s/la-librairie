// Auth service: registration, login and token issuing (users table)
const jwt = require('jsonwebtoken');
const db = require('../db/pool');
const { ApiError } = require('../helpers/errors');
const { hashPassword, verifyPassword } = require('../helpers/password');
const { ISSUER } = require('../helpers/jwtAuth');

const EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h';

const fromUserRow = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  role: row.role,
  createdAt: row.created_at,
});

function issueToken(user) {
  const token = jwt.sign(
    { username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', issuer: ISSUER, subject: String(user.id), expiresIn: EXPIRES_IN }
  );
  const { exp } = jwt.decode(token);
  return { token, tokenType: 'Bearer', expiresAt: new Date(exp * 1000).toISOString() };
}

// New users always get the "user" role; admins are created in the database
async function register({ username, email, password }) {
  const passwordHash = await hashPassword(password);
  try {
    const { rows } = await db.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, 'user')
       RETURNING id, username, email, role, created_at`,
      [username, email, passwordHash]
    );
    const user = fromUserRow(rows[0]);
    return { user, ...issueToken(user) };
  } catch (err) {
    if (err.code === '23505') {          // UNIQUE username or email
      const field = err.constraint === 'users_email_key' ? 'email' : 'username';
      throw new ApiError(409, `That ${field} is already registered`);
    }
    throw err;
  }
}

// A hash of a random password, compared when the user does not exist, so an unknown
// username takes as long as a wrong password (no hint about which accounts exist)
const DUMMY_HASH = hashPassword(require('crypto').randomUUID());

async function login({ login, password }) {
  const { rows } = await db.query(
    `SELECT id, username, email, role, created_at, password_hash
       FROM users WHERE username = $1 OR email = LOWER($1)`,
    [login]
  );
  const row = rows[0];
  const ok = await verifyPassword(password, row ? row.password_hash : await DUMMY_HASH);
  if (!row || !ok) throw new ApiError(401, 'Wrong username/email or password');

  const user = fromUserRow(row);
  return { user, ...issueToken(user) };
}

async function getUser(id) {
  const { rows } = await db.query('SELECT id, username, email, role, created_at FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw new ApiError(404, 'User no longer exists');
  return fromUserRow(rows[0]);
}

module.exports = { register, login, getUser };
