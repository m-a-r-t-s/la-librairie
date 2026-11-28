// Recommendation service logic: the recommendations table (docs/contracts.md, section 6).
// Every function takes the signed-in user's ID and only touches that user's rows.
const db = require('../db/pool');
const catalog = require('../clients/catalogClient');
const monolith = require('../clients/monolithClient');
const { ApiError } = require('../helpers/errors');

// The API uses camelCase reasons, the database snake_case
const REASON_FROM_DB = { not_interested: 'notInterested', not_now: 'notNow' };
const REASON_TO_DB = { notInterested: 'not_interested', notNow: 'not_now' };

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

const alreadyDecided = (id, status) => new ApiError(409, `Recommendation ${id} was already ${status}`);

// Marks a proposed recommendation as decided. Only succeeds while it is still "proposed",
// so two decisions at once can't both win.
async function markDecided(userId, id, status, reason) {
  const { rows } = await db.query(
    `UPDATE recommendations
        SET status = $3, decision_reason = $4, decided_at = NOW()
      WHERE id = $1 AND user_id = $2 AND status = 'proposed'
      RETURNING *`,
    [id, userId, status, reason ?? null]
  );
  return rows[0] ?? null;
}

// The monolith refused the add (or failed): pass its answer on; the recommendation stays proposed
function shelfError(status, body) {
  if ([400, 401, 403, 404, 409].includes(status)) {
    return new ApiError(status, body?.error ?? `The core API returned ${status}`, body?.details);
  }
  if (status === 503 || status === 504) {
    return new ApiError(503, body?.error ?? 'The core API is unavailable. Please try again later.');
  }
  console.error(`Core API returned ${status} for add-to-shelf:`, body?.error);
  return new ApiError(502, 'The core API returned an unexpected error');
}

// PATCH /api/recommendations/:id
//   rejected: records the decision and the reason
//   accepted: adds the book to the user's shelf through the monolith (with their token), then
//             records the decision; if the monolith refuses, nothing changes here
async function decideRecommendation(userId, id, decision, auth) {
  const { rows: [current] } = await db.query(
    'SELECT * FROM recommendations WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  // Someone else's recommendation answers like one that doesn't exist
  if (!current) throw new ApiError(404, `No recommendation found with ID ${id}`);
  if (current.status !== 'proposed') throw alreadyDecided(id, current.status);

  if (decision.status === 'accepted') {
    const { status, body } = await monolith.addToShelf(auth, decision.shelfId, current.work_id);
    if (status !== 201) throw shelfError(status, body);
  }

  const updated = await markDecided(userId, id, decision.status, REASON_TO_DB[decision.reason]);
  if (!updated) {
    const { rows: [now] } = await db.query('SELECT status FROM recommendations WHERE id = $1', [id]);
    throw alreadyDecided(id, now?.status ?? 'decided');   // decided by another request meanwhile
  }
  const [recommendation] = await withBooks([updated]);
  return recommendation;
}

module.exports = { createRecommendations, listRecommendations, decideRecommendation };
