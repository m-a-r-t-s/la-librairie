// Request validation for the Reading Stats service. Each parser throws ApiError(400).
const { ApiError } = require('./errors');

const MIN_YEAR = 2000;   // same range as POST /api/ai/reading-year (contracts section 6)

const currentYear = () => new Date().getUTCFullYear();

/** ?year=2026 (optional, default this year): a whole year from 2000 to this year */
function parseYearQuery(query) {
  const unknown = Object.keys(query).filter((key) => key !== 'year');
  if (unknown.length) {
    throw new ApiError(400, `Unknown query parameter(s): ${unknown.join(', ')}`, ['Allowed parameters: year']);
  }
  if (query.year === undefined) return currentYear();
  if (Array.isArray(query.year)) throw new ApiError(400, 'Each query parameter may appear only once: year');

  const year = Number(query.year);
  if (!/^\d{4}$/.test(query.year) || year < MIN_YEAR || year > currentYear()) {
    throw new ApiError(400, 'Invalid query parameters', [`year must be a whole year from ${MIN_YEAR} to ${currentYear()}`]);
  }
  return year;
}

/** PUT body: the AI service's My Reading Year result, a JSON object for the same year */
function parseReadingYearBody(body, year) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object (the My Reading Year result)');
  }
  if (body.year !== undefined && body.year !== year) {
    throw new ApiError(400, 'Invalid request body', [`year in the body (${body.year}) must match the year in the query (${year})`]);
  }
  return { ...body, year };
}

module.exports = { parseYearQuery, parseReadingYearBody, MIN_YEAR };
