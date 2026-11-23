//
// La LibrAIrie - API gateway
// index.js - the single entry point: routing, JWT check, request IDs, metrics
//
// For every request:
//   1. find the route (routes.js); unknown paths -> 404
//   2. if the route needs a token, check it with the shared JWT helper -> 401 / continue
//   3. forward it unchanged to the service, with X-Request-Id (proxy.js)
//   4. report method, path pattern, status and duration to Metrics (metrics.js)
//
//   GET /health -> 200 { status: "ok" }  (the gateway itself, for probes)
//
const http = require('http');
const crypto = require('crypto');
const { findRoute } = require('./routes');
const { forward } = require('./proxy');
const { reportRequest } = require('./metrics');
const { verifyToken } = require('./jwtAuth');

const PORT = Number(process.env.PORT) || 8080;
const MAX_BODY_BYTES = 1024 * 1024;      // 1 MB

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Same checks and messages as requireAuth() in jwtAuth.js. Returns an error message, or null if the token is valid. */
function checkToken(req) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return 'Missing token: send "Authorization: Bearer <token>"';
  try {
    verifyToken(token);
    return null;
  } catch (err) {
    return err.name === 'TokenExpiredError' ? 'Token has expired; please log in again' : 'Invalid token';
  }
}

const server = http.createServer((req, res) => {
  const started = process.hrtime.bigint();
  const path = req.url || '/';
  // Keep a caller's request ID (e.g. from NGINX) if it looks sane; otherwise make one
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && /^[\w-]{1,100}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);

  if (path === '/health') return sendJson(res, 200, { status: 'ok' });

  const route = findRoute(path);
  if (!route) return sendJson(res, 404, { error: `No route for ${req.method} ${path.split('?')[0]}` });

  res.on('finish', () => {
    const durationMs = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    reportRequest({ requestId, service: route.service, method: req.method, path, status: res.statusCode, durationMs });
  });

  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
    return sendJson(res, 413, { error: 'Request body is larger than 1 MB' });
  }
  if (route.auth) {
    const problem = checkToken(req);
    if (problem) return sendJson(res, 401, { error: problem });
  }
  forward(req, res, route, requestId);
});

server.listen(PORT, () => console.log(`Gateway listening on http://localhost:${PORT}`));

module.exports = server;
