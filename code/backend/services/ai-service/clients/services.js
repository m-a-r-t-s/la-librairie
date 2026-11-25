// HTTP client for the other La LibrAIrie services (Monolith and Catalog).
// The AI service never touches a database or Open Library itself: it only calls these APIs,
// always with the signed-in user's own token (contracts, section 2), so each service still
// checks who is asking.
const config = require('../config');
const { ApiError } = require('../helpers/errors');

const unavailable = (name) => new ApiError(503, `${name} is unavailable. Please try again later.`);

// GET a JSON resource from another service, forwarding the user's Authorization header.
//   returns { status, body } for 2xx and 4xx responses (the caller decides what a 404 means)
//   throws a 503 ApiError on timeouts, network errors and 5xx responses
async function getJson(name, baseUrl, path, { auth, params = {} } = {}) {
  const url = new URL(baseUrl + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  let response;
  try {
    response = await fetch(url, {
      headers: auth ? { Authorization: auth } : {},
      signal: AbortSignal.timeout(config.upstreamTimeoutMs),
    });
  } catch (err) {
    console.error(`${name} request failed:`, err.message);
    throw unavailable(name);
  }
  if (response.status >= 500) {
    console.error(`${name} returned ${response.status} for ${url.pathname}`);
    throw unavailable(name);
  }
  return { status: response.status, body: await response.json().catch(() => null) };
}

// Monolith: GET /api/users/{userId}/history (needs the user's token; own history only)
const getReadingHistory = (userId, filters, auth) =>
  getJson('The core API', config.monolithUrl, `/api/users/${userId}/history`, { auth, params: filters });

// Catalog: GET /api/books/search (public)
const searchBooks = (params, auth) =>
  getJson('The catalog', config.catalogUrl, '/api/books/search', { auth, params });

// Catalog: GET /api/books/{workId} (public)
const getBookDetails = (workId, auth) =>
  getJson('The catalog', config.catalogUrl, `/api/books/${encodeURIComponent(workId)}`, { auth });

module.exports = { getReadingHistory, searchBooks, getBookDetails };
