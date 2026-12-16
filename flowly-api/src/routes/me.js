'use strict';
const router = require('express').Router();
const a = require('../utils/asyncHandler');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const schemas = require('../validators/auth');
const ctrl = require('../controllers/authController');

router.use(requireAuth);
router.get('/', a(ctrl.getMe));
router.patch('/', validate({ body: schemas.updateMe }), a(ctrl.updateMe));
router.put('/password', authLimiter, validate({ body: schemas.changePassword }), a(ctrl.changePassword));
router.delete('/', authLimiter, validate({ body: schemas.deleteMe }), a(ctrl.deleteMe));

module.exports = router;
