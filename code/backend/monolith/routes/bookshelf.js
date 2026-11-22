// Bookshelf routes, mounted at /api
// Every route needs a token; users only see and change their own shelves.
const express = require('express');
const bookshelf = require('../controllers/bookshelfController');
const { requireAuth } = require('../helpers/jwtAuth');

const router = express.Router();
router.use('/shelves', requireAuth());

// Shelves
router.get('/shelves', bookshelf.listShelves);
router.post('/shelves', bookshelf.createShelf);
router.get('/shelves/:shelfId', bookshelf.getShelf);
router.patch('/shelves/:shelfId', bookshelf.renameShelf);
router.delete('/shelves/:shelfId', bookshelf.deleteShelf);

// Shelf entries (books on a shelf)
router.post('/shelves/:shelfId/books', bookshelf.addBookToShelf);
router.patch('/shelves/:shelfId/books/:workId', bookshelf.updateEntry);
router.delete('/shelves/:shelfId/books/:workId', bookshelf.removeEntry);

module.exports = router;
