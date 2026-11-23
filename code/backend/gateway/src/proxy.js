//
// proxy.js - forwards one request to a service and streams the answer back
//
// Uses Node's http module directly: the request body and the response are streamed,
// never parsed, so the gateway works the same for JSON, GraphQL and anything else.
//
const http = require('http');
const https = require('https');

const DEFAULT_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS) || 15000;

// Hop-by-hop headers belong to one connection only and must not be forwarded
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'upgrade', 'host'];

function sendError(res, status, message) {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: message }));
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{ target: string, service: string, timeoutMs?: number }} route
 * @param {string} requestId
 */
function forward(req, res, route, requestId) {
  const target = new URL(route.target);
  const timeoutMs = route.timeoutMs || DEFAULT_TIMEOUT_MS;

  const headers = { ...req.headers };
  for (const name of HOP_BY_HOP) delete headers[name];
  headers['x-request-id'] = requestId;
  headers['x-forwarded-for'] = [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', ');
  headers['x-forwarded-host'] = req.headers.host || '';

  const client = target.protocol === 'https:' ? https : http;
  const upstream = client.request({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port,
    method: req.method,
    path: req.url,                       // unchanged path and query string
    headers,
  });

  upstream.setTimeout(timeoutMs, () => upstream.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));

  upstream.on('response', (up) => {
    const out = { ...up.headers, 'x-request-id': requestId };
    delete out.connection;
    res.writeHead(up.statusCode, out);
    up.pipe(res);
  });

  upstream.on('error', (err) => {
    if (err.code === 'ETIMEDOUT') {
      sendError(res, 504, `${route.service} did not respond within ${timeoutMs} ms`);
    } else {
      sendError(res, 502, `${route.service} is unavailable`);
    }
  });

  req.pipe(upstream);
}

module.exports = { forward };
