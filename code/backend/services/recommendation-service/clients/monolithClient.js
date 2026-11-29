// The monolith's add-to-shelf, used when the user accepts a recommendation
// (docs/contracts.md, section 8): POST /api/shelves/{shelfId}/books, with the user's own token,
// so the monolith checks that the shelf is theirs and that the book isn't already on it.
const config = require('../config');
const { ApiError } = require('../helpers/errors');

/** Returns { status, body } for any HTTP answer; throws a 503 ApiError if the monolith can't be reached. */
async function addToShelf(auth, shelfId, workId) {
  let response;
  try {
    response = await fetch(`${config.monolithUrl}/api/shelves/${shelfId}/books`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workId, status: 'wantToRead' }),
      signal: AbortSignal.timeout(config.upstreamTimeoutMs),
    });
  } catch (err) {
    console.error('Core API request failed:', err.message);
    throw new ApiError(503, 'The core API is unavailable. Please try again later.');
  }
  return { status: response.status, body: await response.json().catch(() => null) };
}

module.exports = { addToShelf };
