//
// routes.js - which path goes to which service (docs/contracts.md, section 4)
//
// Checked top to bottom; the first prefix that matches wins. Paths are NOT rewritten:
// GET /api/books/OL27448W reaches the Catalog as GET /api/books/OL27448W.
//
//   auth: true   -> the gateway rejects requests without a valid token (401) before forwarding
//   auth: false  -> forwarded as is (the service may still check a token itself)
//
const env = (name, fallback) => process.env[name] || fallback;

const MONOLITH = env('MONOLITH_URL', 'http://localhost:3000');

const ROUTES = [
  { prefix: '/api/auth/',            service: 'monolith',               target: MONOLITH,                                                   auth: false },
  { prefix: '/api/shelves',          service: 'monolith',               target: MONOLITH,                                                   auth: true },
  { prefix: '/api/users/',           service: 'monolith',               target: MONOLITH,                                                   auth: true },
  { prefix: '/api/admin/',           service: 'monolith',               target: MONOLITH,                                                   auth: true },
  { prefix: '/api-docs',             service: 'monolith',               target: MONOLITH,                                                   auth: false },
  { prefix: '/api/books',            service: 'catalog-service',        target: env('CATALOG_URL', MONOLITH),                               auth: false },
  // GraphQL checks the token itself, field by field (the book query is public, and GraphiQL must load)
  { prefix: '/graphql',              service: 'graphql-service',        target: env('GRAPHQL_URL', 'http://localhost:4000'),                auth: false },
  { prefix: '/api/recommendations',  service: 'recommendation-service', target: env('RECOMMENDATION_URL', 'http://localhost:3003'),         auth: true },
  { prefix: '/api/ai/',              service: 'ai-service',             target: env('AI_URL', 'http://localhost:3001'),                     auth: true, timeoutMs: 35000 },
  { prefix: '/api/stats',            service: 'reading-stats-service',  target: env('READING_STATS_URL', 'http://localhost:3004'),          auth: true },
  { prefix: '/api/metrics',          service: 'metrics-service',        target: env('METRICS_URL', 'http://localhost:3005'),                auth: true },
];

/** The route for a path, or undefined. "/api/shelves" matches /api/shelves and /api/shelves/3, not /api/shelvesX. */
function findRoute(path) {
  return ROUTES.find(({ prefix }) =>
    prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`));
}

module.exports = { ROUTES, findRoute };
