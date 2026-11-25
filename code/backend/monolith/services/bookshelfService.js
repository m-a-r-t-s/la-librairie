// Bookshelf service: shelves and the books on them (shelves and shelf_entries tables)
//
// Ownership: every function takes the signed-in user's ID. A shelf that does not exist
// and a shelf that belongs to someone else both return 404, so the API never reveals
// which shelf IDs exist.
const db = require('../db/pool');
const catalog = require('./catalogClient');
const { bookFromRow } = catalog;
const { ApiError } = require('../helpers/errors');
const { STATUS_TO_DB, STATUS_FROM_DB } = require('../helpers/bookshelfValidation');

const fromEntryRow = (row, book) => ({
  id: row.id,
  shelfId: row.shelf_id,
  workId: row.work_id,
  status: STATUS_FROM_DB[row.status],
  rating: row.rating,
  notes: row.notes,
  addedAt: row.added_at,
  updatedAt: row.updated_at,
  book,
});

const fromShelfRow = (row) => ({
  id: row.id,
  name: row.name,
  entryCount: Number(row.entry_count ?? 0),
  createdAt: row.created_at,
});

const shelfNotFound = (shelfId) => new ApiError(404, `No shelf found with ID ${shelfId}`);
const duplicateName = (name) => new ApiError(409, `You already have a shelf named "${name}"`);

// Returns the shelf row if it exists and belongs to the user; otherwise 404
async function getOwnedShelf(userId, shelfId) {
  const { rows } = await db.query(
    'SELECT id, name, created_at FROM shelves WHERE id = $1 AND user_id = $2',
    [shelfId, userId]
  );
  if (!rows[0]) throw shelfNotFound(shelfId);
  return rows[0];
}

const ENTRY_COLUMNS = `e.id, e.shelf_id, e.work_id, e.status, e.rating, e.notes, e.added_at, e.updated_at,
  b.title, b.authors, b.cover_id, b.subjects, b.first_publish_year, b.page_count`;

// ---------------------------------------------------------------- shelves

// The user's shelves with their book counts, oldest first (empty shelves included)
async function listShelves(userId) {
  const { rows } = await db.query(
    `SELECT s.id, s.name, s.created_at, COUNT(e.id) AS entry_count
       FROM shelves s
       LEFT JOIN shelf_entries e ON e.shelf_id = s.id
      WHERE s.user_id = $1
      GROUP BY s.id
      ORDER BY s.created_at, s.id`,
    [userId]
  );
  return rows.map(fromShelfRow);
}

async function createShelf(userId, name) {
  try {
    const { rows } = await db.query(
      'INSERT INTO shelves (user_id, name) VALUES ($1, $2) RETURNING id, name, created_at',
      [userId, name]
    );
    return fromShelfRow(rows[0]);
  } catch (err) {
    if (err.code === '23505') throw duplicateName(name);    // UNIQUE (user_id, name)
    throw err;
  }
}

// One shelf with all of its entries and their book details, newest first
async function getShelf(userId, shelfId) {
  const shelf = await getOwnedShelf(userId, shelfId);
  const { rows } = await db.query(
    `SELECT ${ENTRY_COLUMNS}
       FROM shelf_entries e
       JOIN books b ON b.work_id = e.work_id
      WHERE e.shelf_id = $1
      ORDER BY e.added_at DESC, e.id DESC`,
    [shelfId]
  );
  const entries = rows.map((row) => fromEntryRow(row, bookFromRow(row)));
  return { ...fromShelfRow({ ...shelf, entry_count: entries.length }), entries };
}

async function renameShelf(userId, shelfId, name) {
  try {
    const { rows } = await db.query(
      `UPDATE shelves SET name = $3 WHERE id = $1 AND user_id = $2
       RETURNING id, name, created_at,
                 (SELECT COUNT(*) FROM shelf_entries WHERE shelf_id = $1) AS entry_count`,
      [shelfId, userId, name]
    );
    if (!rows[0]) throw shelfNotFound(shelfId);
    return fromShelfRow(rows[0]);
  } catch (err) {
    if (err.code === '23505') throw duplicateName(name);
    throw err;
  }
}

// Deleting a shelf also deletes its entries (ON DELETE CASCADE); the cached books stay
async function deleteShelf(userId, shelfId) {
  const { rowCount } = await db.query('DELETE FROM shelves WHERE id = $1 AND user_id = $2', [shelfId, userId]);
  if (rowCount === 0) throw shelfNotFound(shelfId);
}

// ---------------------------------------------------------------- entries

// Add a book to a shelf (activity diagram, Figure 2):
//   shelf missing or not the user's -> 404, work missing -> 404,
//   Open Library down on a cache miss -> 503, already on this shelf -> 409.
// Returns the new entry with the book's details.
async function addBookToShelf(userId, shelfId, { workId, status, rating, notes }) {
  await getOwnedShelf(userId, shelfId);

  // Books table first, then the Catalog service (which caches the work); guarantees the
  // books row exists for the foreign key
  const book = await catalog.getWorkById(workId);
  if (!book) throw new ApiError(404, `No Open Library work found with ID ${workId}`);

  // Open Library may redirect a merged work to a new ID, so store the ID we actually cached
  try {
    const { rows } = await db.query(
      `INSERT INTO shelf_entries (shelf_id, work_id, status, rating, notes)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, shelf_id, work_id, status, rating, notes, added_at, updated_at`,
      [shelfId, book.workId, STATUS_TO_DB[status], rating, notes]
    );
    return fromEntryRow(rows[0], book);
  } catch (err) {
    if (err.code === '23505') {          // UNIQUE (shelf_id, work_id)
      throw new ApiError(409, `Book ${book.workId} is already on shelf ${shelfId}`);
    }
    if (err.code === '23503' && err.constraint === 'shelf_entries_shelf_id_fkey') {
      throw shelfNotFound(shelfId);      // shelf deleted mid-request
    }
    throw err;
  }
}

// Change status, rating and/or notes. Only the fields in "changes" are updated;
// null clears rating or notes. updated_at is set by the database trigger.
async function updateEntry(userId, shelfId, workId, changes) {
  await getOwnedShelf(userId, shelfId);

  const columns = { status: 'status', rating: 'rating', notes: 'notes' };
  const sets = [];
  const params = [shelfId, workId];
  for (const [field, value] of Object.entries(changes)) {
    params.push(field === 'status' ? STATUS_TO_DB[value] : value);
    sets.push(`${columns[field]} = $${params.length}`);
  }

  const { rows } = await db.query(
    `WITH updated AS (
       UPDATE shelf_entries SET ${sets.join(', ')}
        WHERE shelf_id = $1 AND work_id = $2
        RETURNING *)
     SELECT ${ENTRY_COLUMNS} FROM updated e JOIN books b ON b.work_id = e.work_id`,
    params
  );
  if (!rows[0]) throw new ApiError(404, `Book ${workId} is not on shelf ${shelfId}`);
  return fromEntryRow(rows[0], bookFromRow(rows[0]));
}

async function removeEntry(userId, shelfId, workId) {
  await getOwnedShelf(userId, shelfId);
  const { rowCount } = await db.query('DELETE FROM shelf_entries WHERE shelf_id = $1 AND work_id = $2', [shelfId, workId]);
  if (rowCount === 0) throw new ApiError(404, `Book ${workId} is not on shelf ${shelfId}`);
}

module.exports = {
  listShelves, createShelf, getShelf, renameShelf, deleteShelf, addBookToShelf, updateEntry, removeEntry,
};
