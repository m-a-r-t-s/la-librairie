// Admin routes, mounted at /api/admin
// Moderation: admins can see, rename and delete any user's shelf (e.g. a shelf with an
// offensive name), and read the moderation log. Every route needs a token with the admin role:
// no token -> 401, other role -> 403.
const express = require('express');
const admin = require('../controllers/adminController');
const { requireAuth } = require('../helpers/jwtAuth');

const router = express.Router();
router.use(requireAuth('admin'));

router.get('/shelves', admin.listShelves);
router.patch('/shelves/:shelfId', admin.renameShelf);
router.delete('/shelves/:shelfId', admin.deleteShelf);
router.get('/moderation-log', admin.getModerationLog);

module.exports = router;
