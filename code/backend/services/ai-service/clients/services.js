// HTTP client for the other La LibrAIrie services (Monolith, Catalog, Recommendation and Reading Stats).
// The AI service never touches a database or Open Library itself: it only calls these APIs,
// always with the signed-in user's own token (contracts, section 2), so each service still
// checks who is asking.
const config = require('../config');
const { ApiError } = require('../helpers/errors');

const unavailable = (name) => new ApiError(503, `${name} is unavailable. Please try again later.`);

// Call another service with JSON, forwarding the user's Authorization header.
//   returns { status, body } for 2xx and 4xx responses (the caller decides what a 404 means)
//   throws a 503 ApiError on timeouts, network errors and 5xx responses
async function requestJson(name, baseUrl, path, { auth, params = {}, method = 'GET', body } = {}) {
  const url = new URL(baseUrl + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  const headers = auth ? { Authorization: auth } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(config.upstreamTimeoutMs),
    });
  } catch (err) {
    console.error(`${name} request failed:`, err.message);
    throw unavailable(name);
  }
  if (response.status >= 500) {
    console.error(`${name} returned ${response.status} for ${method} ${url.pathname}`);
    throw unavailable(name);
  }
  return { status: response.status, body: await response.json().catch(() => null) };
}

const getJson = (name, baseUrl, path, options = {}) => requestJson(name, baseUrl, path, options);

// Monolith: GET /api/users/{userId}/history (needs the user's token; own history only)
const getReadingHistory = (userId, filters, auth) =>
  getJson('The core API', config.monolithUrl, `/api/users/${userId}/history`, { auth, params: filters });

// Catalog: GET /api/books/search (public)
const searchBooks = (params, auth) =>
  getJson('The catalog', config.catalogUrl, '/api/books/search', { auth, params });

// Catalog: GET /api/books/{workId} (public)
const getBookDetails = (workId, auth) =>
  getJson('The catalog', config.catalogUrl, `/api/books/${encodeURIComponent(workId)}`, { auth });

// Recommendation: POST /internal/recommendations (saves the concierge's picks for the token's user)
//   picks: [{ workId, explanation }]; returns 201 { recommendations } with an id for each pick
const saveRecommendations = (request, picks, auth) =>
  requestJson('The recommendation service', config.recommendationUrl, '/internal/recommendations', {
    auth, method: 'POST', body: { request, picks },
  });

// Recommendation: GET /api/recommendations?status=rejected (the user's own rejected picks,
// each with reason notInterested or notNow and decidedAt)
const getRejectedRecommendations = (auth) =>
  getJson('The recommendation service', config.recommendationUrl, '/api/recommendations', {
    auth, params: { status: 'rejected' },
  });

// Reading Stats: GET /api/stats/me?year= (the user's numbers for that year:
// { year, booksRead, pagesRead, averageRating, topSubjects, monthly })
const getStats = (year, auth) =>
  getJson('The reading stats service', config.readingStatsUrl, '/api/stats/me', { auth, params: { year } });

// Reading Stats: GET /api/stats/me/reading-year?year= (the saved My Reading Year; 404 if none yet)
const getSavedReadingYear = (year, auth) =>
  getJson('The reading stats service', config.readingStatsUrl, '/api/stats/me/reading-year', { auth, params: { year } });

// Reading Stats: PUT /api/stats/me/reading-year?year= (saves the result for the token's user)
const saveReadingYear = (year, result, auth) =>
  requestJson('The reading stats service', config.readingStatsUrl, '/api/stats/me/reading-year', {
    auth, params: { year }, method: 'PUT', body: result,
  });

module.exports = {
  getReadingHistory, searchBooks, getBookDetails, saveRecommendations, getRejectedRecommendations,
  getStats, getSavedReadingYear, saveReadingYear,
};
