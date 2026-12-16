'use strict';
const router = require('express').Router();
const a = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const { requireAllowedOrigin } = require('../middleware/originCheck');
const schemas = require('../validators/auth');
const ctrl = require('../controllers/authController');

router.post('/register', authLimiter, validate({ body: schemas.register }), a(ctrl.register));
router.post('/login', authLimiter, validate({ body: schemas.login }), a(ctrl.login));
// Refresh runs on every page load, so it uses the global limit; it is protected by
// the HttpOnly cookie + Origin allow-list check instead.
router.post('/refresh', requireAllowedOrigin, a(ctrl.refresh));
router.post('/logout', requireAllowedOrigin, a(ctrl.logout));

module.exports = router;
