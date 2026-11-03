// Request validation helpers
// Each throws an ApiError(400) with a clear message
const { ApiError } = require('./errors');

const WORK_ID_PATTERN = /^OL\d+W$/;
const SEARCH_PARAMS = ['q', 'author', 'subject', 'limit'];
const MAX_TERM_LENGTH = 200;

// Validate GET /api/books/search query parameters and return clean values
function parseSearchQuery(query) {
  const unknown = Object.keys(query).filter((key) => !SEARCH_PARAMS.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown query parameter(s): ${unknown.join(', ')}`, [`Allowed parameters: ${SEARCH_PARAMS.join(', ')}`]);
  }

  const terms = {};
  for (const key of ['q', 'author', 'subject']) {
    if (query[key] === undefined) continue;
    const value = String(query[key]).trim();
    if (value.length > MAX_TERM_LENGTH) {
      throw new ApiError(400, `${key} must be at most ${MAX_TERM_LENGTH} characters`);
    }
    if (value) terms[key] = value;
  }
  if (Object.keys(terms).length === 0) {
    throw new ApiError(400, 'Provide at least one of: q, author, subject');
  }

  let limit = 10;
  if (query.limit !== undefined) {
    limit = Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new ApiError(400, 'limit must be a whole number from 1 to 50');
    }
  }

  return { ...terms, limit };
}

// Validate an Open Library work ID such as OL27448W
function validateWorkId(workId) {
  if (!WORK_ID_PATTERN.test(workId)) {
    throw new ApiError(400, 'workId must be an Open Library work ID, e.g. OL27448W');
  }
}

module.exports = { parseSearchQuery, validateWorkId };