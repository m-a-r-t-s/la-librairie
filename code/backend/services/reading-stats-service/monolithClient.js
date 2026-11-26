// The Reading Stats service's only data source: the monolith's reading history
// (GET /api/users/{userId}/history?status=read, docs/contracts.md section 8).
// It always forwards the user's own Authorization header (contracts section 2), so the
// monolith still checks who is asking; this service never touches the database.
const { ApiError } = require('./helpers/errors');

const MONOLITH_URL = (process.env.MONOLITH_URL || 'http://localhost:3000').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.MONOLITH_TIMEOUT_MS) || 5000;

/** The user's finished books: the monolith's history entries with status "read" */
async function getReadHistory(userId, authorization) {
  const url = `${MONOLITH_URL}/api/users/${encodeURIComponent(userId)}/history?status=read`;

  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: authorization },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new ApiError(504, 'The reading history took too long to load. Please try again.');
    console.error('Monolith request failed:', err.message);
    throw new ApiError(503, 'The reading history is unavailable. Please try again later.');
  }

  // The token was already checked here, so a 401 means it expired in between: pass it on
  if (response.status === 401) throw new ApiError(401, 'Token has expired; please log in again');
  if (!response.ok) {
    console.error(`Monolith returned ${response.status} for the history of user ${userId}`);
    throw new ApiError(502, 'The reading history could not be loaded. Please try again later.');
  }

  const body = await response.json().catch(() => null);
  if (!body || !Array.isArray(body.entries)) {
    throw new ApiError(502, 'The reading history could not be loaded. Please try again later.');
  }
  return body.entries;
}

module.exports = { getReadHistory };
