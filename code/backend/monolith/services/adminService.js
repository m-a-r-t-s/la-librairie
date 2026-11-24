// Admin service: shelf moderation across all users (shelves, shelf_entries and users tables).
// Unlike bookshelfService, these functions do not check ownership: the route only lets admins in.
const db = require('../db/pool');
const { ApiError } = require('../helpers/errors');

const fromRow = (row) => ({
  id: row.id,
  name: row.name,
  owner: row.username,
  ownerId: row.user_id,
  entryCount: Number(row.entry_count ?? 0),
  createdAt: row.created_at,
});

const shelfNotFound = (shelfId) => new ApiError(404, `No shelf found with ID ${shelfId}`);

// Escape % and _ so a search for "100%" matches literally
const likePattern = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

// Every user's shelves, newest first; optionally only those whose name or owner matches "search"
async function listAllShelves({ search, limit }) {
  const params = [];
  let where = '';
  if (search) {
    params.push(likePattern(search));
    where = 'WHERE s.name ILIKE $1 OR u.username ILIKE $1';
  }
  params.push(limit);
  const { rows } = await db.query(
    `SELECT s.id, s.name, s.user_id, s.created_at, u.username, COUNT(e.id) AS entry_count
       FROM shelves s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN shelf_entries e ON e.shelf_id = s.id
       ${where}
      GROUP BY s.id, u.username
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT $${params.length}`,
    params
  );
  return rows.map(fromRow);
}

// Rename any user's shelf; the owner stays the same
async function renameAnyShelf(shelfId, name) {
  try {
    const { rows } = await db.query(
      `WITH s AS (
         UPDATE shelves SET name = $2 WHERE id = $1
         RETURNING id, name, user_id, created_at
       )
       SELECT s.id, s.name, s.user_id, s.created_at, u.username,
              (SELECT COUNT(*) FROM shelf_entries WHERE shelf_id = s.id) AS entry_count
         FROM s JOIN users u ON u.id = s.user_id`,
      [shelfId, name]
    );
    if (!rows[0]) throw shelfNotFound(shelfId);
    return fromRow(rows[0]);
  } catch (err) {
    if (err.code === '23505') throw new ApiError(409, `The owner already has a shelf named "${name}"`);
    throw err;
  }
}

// Delete any user's shelf with its entries (ON DELETE CASCADE); returns what was deleted
async function deleteAnyShelf(shelfId) {
  const { rows } = await db.query(
    `WITH s AS (DELETE FROM shelves WHERE id = $1 RETURNING id, name, user_id, created_at)
     SELECT s.id, s.name, s.user_id, s.created_at, u.username, 0 AS entry_count
       FROM s JOIN users u ON u.id = s.user_id`,
    [shelfId]
  );
  if (!rows[0]) throw shelfNotFound(shelfId);
  return fromRow(rows[0]);
}

module.exports = { listAllShelves, renameAnyShelf, deleteAnyShelf };
