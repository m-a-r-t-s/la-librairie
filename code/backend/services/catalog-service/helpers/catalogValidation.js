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

const MAX_BATCH_IDS = 50;

// Validate GET /api/books?ids=OL27448W,OL82563W and return the IDs, duplicates removed, order kept
function parseIdsQuery(query) {
  const unknown = Object.keys(query).filter((key) => key !== 'ids');
  if (unknown.length) {
    throw new ApiError(400, `Unknown query parameter(s): ${unknown.join(', ')}`, ['Allowed parameters: ids']);
  }
  if (typeof query.ids !== 'string' || !query.ids.trim()) {
    throw new ApiError(400, 'ids is required: a comma-separated list of work IDs, e.g. ids=OL27448W,OL82563W');
  }

  const ids = [...new Set(query.ids.split(',').map((id) => id.trim()).filter(Boolean))];
  const invalid = ids.filter((id) => !WORK_ID_PATTERN.test(id));
  if (invalid.length) {
    throw new ApiError(400, 'Invalid work ID(s)', invalid.map((id) => `${id} is not an Open Library work ID, e.g. OL27448W`));
  }
  if (ids.length > MAX_BATCH_IDS) {
    throw new ApiError(400, `At most ${MAX_BATCH_IDS} work IDs per request`);
  }
  return ids;
}

module.exports = { parseSearchQuery, validateWorkId, parseIdsQuery };