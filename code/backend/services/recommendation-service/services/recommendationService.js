// Recommendation service logic: the recommendations table (docs/contracts.md, section 6).
// Every function takes the signed-in user's ID and only touches that user's rows.
const db = require('../db/pool');
const catalog = require('../clients/catalogClient');
const { ApiError } = require('../helpers/errors');

// The API uses camelCase reasons, the database snake_case
const REASON_FROM_DB = { not_interested: 'notInterested', not_now: 'notNow' };

const fromRow = (row, book) => ({
  id: row.id,
  workId: row.work_id,
  book: book ?? null,
  request: row.request_text,
  explanation: row.explanation,
  status: row.status,
  reason: REASON_FROM_DB[row.decision_reason] ?? null,
  createdAt: row.created_at,
  decidedAt: row.decided_at,
});

// Rows -> Recommendations, with book details from one Catalog call
async function withBooks(rows) {
  const books = await catalog.getBooks(rows.map((row) => row.work_id));
  return rows.map((row) => fromRow(row, books.get(row.work_id)));
}

// POST /internal/recommendations: save the concierge's verified picks as "proposed", all or none
async function createRecommendations(userId, { request, picks }) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const rows = [];
    for (const pick of picks) {
      const { rows: [row] } = await client.query(
        `INSERT INTO recommendations (user_id, work_id, request_text, explanation)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [userId, pick.workId, request, pick.explanation]
      );
      rows.push(row);
    }
    await client.query('COMMIT');
    return withBooks(rows);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    // The concierge only saves books the Catalog has verified (and cached); anything else is a bug
    if (err.code === '23503' && err.constraint === 'recommendations_work_id_fkey') {
      throw new ApiError(400, 'Every workId must be a book the Catalog has verified');
    }
    if (err.code === '23503' && err.constraint === 'recommendations_user_id_fkey') {
      throw new ApiError(404, 'The signed-in user no longer exists');
    }
    throw err;
  } finally {
    client.release();
  }
}

// GET /api/recommendations: the user's own recommendations, newest first, optionally one status
async function listRecommendations(userId, { status }) {
  const params = [userId];
  let where = 'user_id = $1';
  if (status) {
    params.push(status);
    where += ' AND status = $2';
  }
  const { rows } = await db.query(
    `SELECT * FROM recommendations WHERE ${where} ORDER BY created_at DESC, id DESC`,
    params
  );
  return withBooks(rows);
}

module.exports = { createRecommendations, listRecommendations };
