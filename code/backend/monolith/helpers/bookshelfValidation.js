// Bookshelf request validation helpers
// Each throws an ApiError(400) with a clear message
const { ApiError } = require('./errors');
const { validateWorkId } = require('./catalogValidation');

const MAX_INT = 2147483647;            // PostgreSQL INTEGER upper bound
const MAX_NOTES_LENGTH = 5000;
const MAX_SHELF_NAME = 100;
const ADD_BOOK_FIELDS = ['workId', 'status', 'rating', 'notes'];
const UPDATE_ENTRY_FIELDS = ['status', 'rating', 'notes'];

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

// Validate a work ID from the URL (e.g. :workId)
function parseWorkIdParam(value) {
  validateWorkId(value);
  return value;
}

// Body must be a JSON object with only the allowed fields
function requireObject(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new ApiError(400, `Unknown field(s): ${unknown.join(', ')}`, [`Allowed fields: ${allowed.join(', ')}`]);
  }
}

// Shared checks for rating and notes; adds messages to "problems"
function checkRating(rating, problems) {
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    problems.push('rating must be a whole number from 1 to 5, or null');
  }
}
function checkNotes(notes, problems) {
  if (notes !== null && typeof notes !== 'string') {
    problems.push('notes must be a string or null');
  } else if (typeof notes === 'string' && notes.length > MAX_NOTES_LENGTH) {
    problems.push(`notes must be at most ${MAX_NOTES_LENGTH} characters`);
  }
}
const cleanNotes = (notes) => (typeof notes === 'string' ? notes.trim() || null : null);

// POST /api/shelves and PATCH /api/shelves/:shelfId: { name }
function parseShelfBody(body) {
  requireObject(body, ['name']);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > MAX_SHELF_NAME) {
    throw new ApiError(400, 'Invalid request body', [`name is required: 1-${MAX_SHELF_NAME} characters`]);
  }
  return { name };
}

// PATCH /api/shelves/:shelfId/books/:workId: any of { status, rating, notes }
// Returns only the fields that were sent; null clears rating or notes.
function parseUpdateEntryBody(body) {
  requireObject(body, UPDATE_ENTRY_FIELDS);
  const fields = Object.keys(body);
  if (fields.length === 0) {
    throw new ApiError(400, 'Nothing to update', [`Send at least one of: ${UPDATE_ENTRY_FIELDS.join(', ')}`]);
  }

  const problems = [];
  if ('status' in body && !STATUSES.includes(body.status)) {
    problems.push(`status must be one of: ${STATUSES.join(', ')}`);
  }
  if ('rating' in body) checkRating(body.rating, problems);
  if ('notes' in body) checkNotes(body.notes, problems);
  if (problems.length) throw new ApiError(400, 'Invalid request body', problems);

  const changes = {};
  if ('status' in body) changes.status = body.status;
  if ('rating' in body) changes.rating = body.rating;
  if ('notes' in body) changes.notes = cleanNotes(body.notes);
  return changes;
}

// Validate the POST /api/shelves/:shelfId/books body and return clean values
function parseAddBookBody(body) {
  requireObject(body, ADD_BOOK_FIELDS);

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
  checkRating(rating, problems);
  checkNotes(notes, problems);

  if (problems.length) throw new ApiError(400, 'Invalid request body', problems);
  return { workId, status, rating, notes: cleanNotes(notes) };
}

module.exports = {
  parseId, parseWorkIdParam, parseAddBookBody, parseShelfBody, parseUpdateEntryBody,
  STATUS_TO_DB, STATUS_FROM_DB, STATUSES,
};
