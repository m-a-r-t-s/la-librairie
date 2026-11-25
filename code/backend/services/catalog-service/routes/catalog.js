// Catalog routes, mounted at /api/books
const express = require('express');
const catalog = require('../controllers/catalogController');

const router = express.Router();

router.get('/', catalog.getBooks);
router.get('/search', catalog.searchBooks);
router.get('/:workId', catalog.getBook);

module.exports = router;