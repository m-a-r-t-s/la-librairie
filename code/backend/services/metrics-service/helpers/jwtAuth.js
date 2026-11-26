// JWT check for every La LibrAIrie service.
//
// SHARED FILE: the original lives in code/backend/monolith/helpers/jwtAuth.js.
// Other services copy it unchanged (it needs only the "jsonwebtoken" package and
// the JWT_SECRET environment variable, which must be the same in every service).
//
// Usage:
//   const { requireAuth } = require('./jwtAuth');
//   router.get('/me', requireAuth(), handler);                    // any signed-in user
//   router.delete('/books/:id', requireAuth('admin'), handler);   // admins only
//   // in the handler: req.user = { id: 1, username: 'reader1', role: 'user' }
//
// Token: "Authorization: Bearer <token>", HS256, issuer "la-librairie".
// Claims: sub (user id as a string), username, role ("user" | "admin"), iat, exp.
// Errors: 401 { error } for a missing, malformed, invalid or expired token;
//         403 { error } for a valid token with the wrong role.
const jwt = require('jsonwebtoken');

const ISSUER = 'la-librairie';
const ROLES = ['user', 'admin'];
const SECRET = process.env.JWT_SECRET;

// Fail at startup, not on the first request
if (!SECRET || SECRET.length < 32) {
  throw new Error('JWT_SECRET must be set and at least 32 characters long (see .env.example)');
}

/** Verifies a token string and returns { id, username, role }. Throws if invalid. */
function verifyToken(token) {
  const claims = jwt.verify(token, SECRET, { algorithms: ['HS256'], issuer: ISSUER });
  const id = Number(claims.sub);
  if (!Number.isSafeInteger(id) || id < 1 || !ROLES.includes(claims.role)) {
    throw new jwt.JsonWebTokenError('unexpected claims');
  }
  return { id, username: claims.username, role: claims.role };
}

/**
 * Express middleware: requires a valid token, and optionally one of the given roles.
 * @param {...string} roles - allowed roles; none means any signed-in user
 */
function requireAuth(...roles) {
  return (req, res, next) => {
    const [scheme, token] = (req.get('Authorization') || '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ error: 'Missing token: send "Authorization: Bearer <token>"' });
    }
    try {
      req.user = verifyToken(token);
    } catch (err) {
      const message = err.name === 'TokenExpiredError' ? 'Token has expired; please log in again' : 'Invalid token';
      return res.status(401).json({ error: message });
    }
    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to do this' });
    }
    next();
  };
}

module.exports = { requireAuth, verifyToken, ISSUER, ROLES };
