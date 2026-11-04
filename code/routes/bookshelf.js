// Bookshelf routes, mounted at /api
const express = require('express');
const bookshelf = require('../controllers/bookshelfController');

const router = express.Router();

router.post('/shelves/:shelfId/books', bookshelf.addBookToShelf);

module.exports = router;
