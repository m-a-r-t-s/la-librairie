// Bookshelf service: shelves and the books on them (shelf_entries table)
const db = require('../db/pool');
const catalogService = require('./catalogService');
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

async function shelfExists(shelfId) {
  const { rows } = await db.query('SELECT 1 FROM shelves WHERE id = $1', [shelfId]);
  return rows.length > 0;
}

// Add a book to a shelf (activity diagram, Figure 2):
//   shelf missing -> 404, work missing -> 404, Open Library down on a cache miss -> 503,
//   already on this shelf -> 409. Returns the new entry with the book's details.
async function addBookToShelf(shelfId, { workId, status, rating, notes }) {
  if (!(await shelfExists(shelfId))) {
    throw new ApiError(404, `No shelf found with ID ${shelfId}`);
  }

  // Cache first, then Open Library; guarantees the books row exists for the foreign key
  const book = await catalogService.getWorkById(workId);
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
      throw new ApiError(409, `Book ${book.workId} is already on shelf ${shelfId}`, [err.detail]);
    }
    if (err.code === '23503' && err.constraint === 'shelf_entries_shelf_id_fkey') {
      throw new ApiError(404, `No shelf found with ID ${shelfId}`);   // shelf deleted mid-request
    }
    throw err;
  }
}

module.exports = { addBookToShelf, shelfExists };
