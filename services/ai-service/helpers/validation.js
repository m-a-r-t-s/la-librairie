// Request validation for the AI service, in the same style as the monolith's helpers
const { ApiError } = require('./errors');

const MAX_INT = 2147483647;            // PostgreSQL INTEGER upper bound, as in the monolith
const MAX_REQUEST_LENGTH = 500;
const CONCIERGE_FIELDS = ['request'];

// Validate a numeric ID from the URL (e.g. :userId) and return it as a number
function parseId(value, name) {
  const id = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(id) || id < 1 || id > MAX_INT) {
    throw new ApiError(400, `${name} must be a positive whole number`);
  }
  return id;
}

// Validate the POST /api/users/:userId/recommendations body and return the request text
function parseConciergeBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }
  const unknown = Object.keys(body).filter((key) => !CONCIERGE_FIELDS.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown field(s): ${unknown.join(', ')}`, [`Allowed fields: ${CONCIERGE_FIELDS.join(', ')}`]);
  }

  const { request } = body;
  if (typeof request !== 'string' || !request.trim()) {
    throw new ApiError(400, 'Invalid request body', ['request is required: describe what you would like to read next']);
  }
  if (request.trim().length > MAX_REQUEST_LENGTH) {
    throw new ApiError(400, 'Invalid request body', [`request must be at most ${MAX_REQUEST_LENGTH} characters`]);
  }
  return request.trim();
}

module.exports = { parseId, parseConciergeBody };
