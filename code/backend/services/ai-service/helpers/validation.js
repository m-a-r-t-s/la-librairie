// Request validation for the AI service, in the same style as the monolith's helpers
const { ApiError } = require('./errors');

const MAX_REQUEST_LENGTH = 500;
const CONCIERGE_FIELDS = ['request'];

// Validate the POST /api/ai/concierge body and return the request text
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

const MIN_YEAR = 2000;

// Validate the POST /api/ai/reading-year body and return the year (2000 to the current year)
function parseReadingYearBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }
  const unknown = Object.keys(body).filter((key) => key !== 'year');
  if (unknown.length) {
    throw new ApiError(400, `Unknown field(s): ${unknown.join(', ')}`, ['Allowed fields: year']);
  }
  const thisYear = new Date().getUTCFullYear();
  if (!Number.isInteger(body.year) || body.year < MIN_YEAR || body.year > thisYear) {
    throw new ApiError(400, 'Invalid request body', [`year is required: a whole year from ${MIN_YEAR} to ${thisYear}`]);
  }
  return body.year;
}

module.exports = { parseConciergeBody, parseReadingYearBody };
