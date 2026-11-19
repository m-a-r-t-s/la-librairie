// HTTP client for the other La LibrAIrie services (Monolith and Catalog).
// The AI service never touches a database or Open Library itself: it only calls these APIs.
const config = require('../config');
const { ApiError } = require('../helpers/errors');

const unavailable = (name) => new ApiError(503, `${name} is unavailable. Please try again later.`);

// GET a JSON resource from another service.
//   returns { status, body } for 2xx and 4xx responses (the caller decides what a 404 means)
//   throws a 503 ApiError on timeouts, network errors and 5xx responses
async function getJson(name, baseUrl, path, params = {}) {
  const url = new URL(baseUrl + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(config.upstreamTimeoutMs) });
  } catch (err) {
    console.error(`${name} request failed:`, err.message);
    throw unavailable(name);
  }
  if (response.status >= 500) {
    console.error(`${name} returned ${response.status} for ${url.pathname}`);
    throw unavailable(name);
  }
  return { status: response.status, body: await response.json() };
}

// Monolith: GET /api/users/{userId}/history
const getReadingHistory = (userId, filters = {}) =>
  getJson('The core API', config.monolithUrl, `/api/users/${userId}/history`, filters);

// Catalog: GET /api/books/search
const searchBooks = (params) => getJson('The catalog', config.catalogUrl, '/api/books/search', params);

// Catalog: GET /api/books/{workId}
const getBookDetails = (workId) =>
  getJson('The catalog', config.catalogUrl, `/api/books/${encodeURIComponent(workId)}`);

module.exports = { getReadingHistory, searchBooks, getBookDetails };
