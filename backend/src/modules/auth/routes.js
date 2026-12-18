const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const schema = require('./schema');
const controller = require('./controller');

const router = express.Router();

// Login is public; everything else needs a token. Login is rate limited in app.js (E-08).
router.post('/login', validate(schema.login), asyncHandler(controller.login));
router.get('/me', authenticate, controller.me);

module.exports = router;
