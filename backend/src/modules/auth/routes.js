const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const schema = require('./schema');
const controller = require('./controller');

const router = express.Router();

// Login is rate limited in app.js (E-08). Refresh and logout use the refresh cookie instead of an
// access token (A-11): they must work after the 15-minute access token has expired.
router.post('/login', validate(schema.login), asyncHandler(controller.login));
router.post('/refresh', asyncHandler(controller.refresh));
router.post('/logout', asyncHandler(controller.logout));
router.post('/change-password', authenticate, validate(schema.changePassword), asyncHandler(controller.changePassword));
router.get('/me', authenticate, controller.me);

module.exports = router;
