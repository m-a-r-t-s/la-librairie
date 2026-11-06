// History service: a user's reading history across all of their shelves.
// This is the AI Reading Concierge's main tool: it reads what the user rated and noted,
// and (with excludeShelved) which books it must never recommend.
const db = require('../db/pool');
const { bookFromRow } = require('./catalogService');
const { ApiError } = require('../helpers/errors');
const { STATUS_TO_DB, STATUS_FROM_DB } = require('../helpers/bookshelfValidation');

const fromHistoryRow = (row) => ({
  id: row.id,
  shelfId: row.shelf_id,
  shelfName: row.shelf_name,
  workId: row.work_id,
  status: STATUS_FROM_DB[row.status],
  rating: row.rating,
  notes: row.notes,
  addedAt: row.added_at,
  updatedAt: row.updated_at,
  book: bookFromRow(row),
});

// Escape LIKE wildcards so a subject such as "100%" is matched literally
const escapeLike = (text) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

async function userExists(userId) {
  const { rows } = await db.query('SELECT 1 FROM users WHERE id = $1', [userId]);
  return rows.length > 0;
}

// Filtered history: shelf_entries JOIN shelves JOIN books, newest activity first.
//   status    -> exact reading status
//   minRating -> rating >= minRating (unrated entries are left out)
//   subject   -> case-insensitive partial match on any of the book's subjects
// A book on two shelves appears once per shelf, since each entry has its own status and rating.
async function getHistory(userId, { status, minRating, subject }) {
  const conditions = ['s.user_id = $1'];
  const params = [userId];

  if (status) {
    params.push(STATUS_TO_DB[status]);
    conditions.push(`e.status = $${params.length}`);
  }
  if (minRating) {
    params.push(minRating);
    conditions.push(`e.rating >= $${params.length}`);
  }
  if (subject) {
    params.push(`%${escapeLike(subject)}%`);
    conditions.push(`EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(b.subjects) AS subj(name)
      WHERE subj.name ILIKE $${params.length})`);
  }

  const { rows } = await db.query(
    `SELECT e.id, e.shelf_id, s.name AS shelf_name, e.work_id, e.status, e.rating, e.notes,
            e.added_at, e.updated_at,
            b.title, b.authors, b.cover_id, b.subjects, b.first_publish_year, b.page_count
       FROM shelf_entries e
       JOIN shelves s ON s.id = e.shelf_id
       JOIN books b ON b.work_id = e.work_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY e.updated_at DESC, e.id DESC`,
    params
  );
  return rows.map(fromHistoryRow);
}

// Every work ID on any of the user's shelves, whatever its status and whatever the filters.
// The concierge drops these from its candidates so it never recommends a book the user already has.
async function getShelvedWorkIds(userId) {
  const { rows } = await db.query(
    `SELECT DISTINCT e.work_id
       FROM shelf_entries e
       JOIN shelves s ON s.id = e.shelf_id
      WHERE s.user_id = $1
      ORDER BY e.work_id`,
    [userId]
  );
  return rows.map((row) => row.work_id);
}

// Returns { entries, excludeWorkIds? }; 404 if the user does not exist.
// A user with no matching entries gets an empty list, not an error.
async function getUserHistory(userId, filters) {
  if (!(await userExists(userId))) {
    throw new ApiError(404, `No user found with ID ${userId}`);
  }

  const [entries, excludeWorkIds] = await Promise.all([
    getHistory(userId, filters),
    filters.excludeShelved ? getShelvedWorkIds(userId) : null,
  ]);
  return { entries, ...(excludeWorkIds && { excludeWorkIds }) };
}

module.exports = { getUserHistory };
