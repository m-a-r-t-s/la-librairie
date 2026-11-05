// Bookshelf request validation helpers
// Each throws an ApiError(400) with a clear message
const { ApiError } = require('./errors');
const { validateWorkId } = require('./catalogValidation');

const MAX_INT = 2147483647;            // PostgreSQL INTEGER upper bound
const MAX_NOTES_LENGTH = 5000;
const ADD_BOOK_FIELDS = ['workId', 'status', 'rating', 'notes'];

// Reading status: the API uses camelCase values, the database uses snake_case
const STATUS_TO_DB = { wantToRead: 'want_to_read', reading: 'reading', read: 'read' };
const STATUS_FROM_DB = Object.fromEntries(Object.entries(STATUS_TO_DB).map(([api, db]) => [db, api]));
const STATUSES = Object.keys(STATUS_TO_DB);

// Validate a numeric ID from the URL (e.g. :shelfId) and return it as a number
function parseId(value, name) {
  const id = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(id) || id < 1 || id > MAX_INT) {
    throw new ApiError(400, `${name} must be a positive whole number`);
  }
  return id;
}

// Validate the POST /api/shelves/:shelfId/books body and return clean values
function parseAddBookBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }

  const unknown = Object.keys(body).filter((key) => !ADD_BOOK_FIELDS.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown field(s): ${unknown.join(', ')}`, [`Allowed fields: ${ADD_BOOK_FIELDS.join(', ')}`]);
  }

  const { workId, status = 'wantToRead', rating = null, notes = null } = body;
  const problems = [];

  if (typeof workId !== 'string') {
    problems.push('workId is required and must be a string, e.g. OL27448W');
  } else {
    try { validateWorkId(workId); } catch (err) { problems.push(err.message); }
  }
  if (!STATUSES.includes(status)) {
    problems.push(`status must be one of: ${STATUSES.join(', ')}`);
  }
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    problems.push('rating must be a whole number from 1 to 5, or null');
  }
  if (notes !== null && typeof notes !== 'string') {
    problems.push('notes must be a string or null');
  } else if (typeof notes === 'string' && notes.length > MAX_NOTES_LENGTH) {
    problems.push(`notes must be at most ${MAX_NOTES_LENGTH} characters`);
  }

  if (problems.length) throw new ApiError(400, 'Invalid request body', problems);

  const trimmedNotes = typeof notes === 'string' ? notes.trim() : null;
  return { workId, status, rating, notes: trimmedNotes || null };
}

module.exports = { parseId, parseAddBookBody, STATUS_TO_DB, STATUS_FROM_DB, STATUSES };
