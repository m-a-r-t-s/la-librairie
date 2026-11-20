// History request validation helpers
// Each throws an ApiError(400) with a clear message
const { ApiError } = require('./errors');
const { STATUSES } = require('./bookshelfValidation');

const HISTORY_PARAMS = ['status', 'minRating', 'subject', 'excludeShelved'];
const MAX_SUBJECT_LENGTH = 200;

// Validate GET /api/users/:userId/history query parameters and return clean values.
// Every filter is optional; with none, the whole history is returned.
function parseHistoryQuery(query) {
  const unknown = Object.keys(query).filter((key) => !HISTORY_PARAMS.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown query parameter(s): ${unknown.join(', ')}`, [`Allowed parameters: ${HISTORY_PARAMS.join(', ')}`]);
  }

  // A repeated parameter (?status=a&status=b) arrives as an array; accept only one value
  const repeated = HISTORY_PARAMS.filter((key) => Array.isArray(query[key]));
  if (repeated.length) {
    throw new ApiError(400, `Each query parameter may appear only once: ${repeated.join(', ')}`);
  }

  const filters = {};
  const problems = [];

  if (query.status !== undefined) {
    if (STATUSES.includes(query.status)) filters.status = query.status;
    else problems.push(`status must be one of: ${STATUSES.join(', ')}`);
  }

  if (query.minRating !== undefined) {
    const minRating = Number(query.minRating);
    if (/^\d+$/.test(query.minRating) && minRating >= 1 && minRating <= 5) filters.minRating = minRating;
    else problems.push('minRating must be a whole number from 1 to 5');
  }

  if (query.subject !== undefined) {
    const subject = String(query.subject).trim();
    if (!subject) problems.push('subject must not be empty');
    else if (subject.length > MAX_SUBJECT_LENGTH) problems.push(`subject must be at most ${MAX_SUBJECT_LENGTH} characters`);
    else filters.subject = subject;
  }

  if (query.excludeShelved !== undefined) {
    if (query.excludeShelved === 'true') filters.excludeShelved = true;
    else if (query.excludeShelved === 'false') filters.excludeShelved = false;
    else problems.push('excludeShelved must be true or false');
  }

  if (problems.length) throw new ApiError(400, 'Invalid query parameters', problems);
  return filters;
}

module.exports = { parseHistoryQuery };
