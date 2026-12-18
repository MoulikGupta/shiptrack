// Checks "Authorization: Bearer <token>" and puts the signed-in user on req.user
// (ARCHITECTURE.md §4.3). The user is re-read from the database on every request,
// so a deactivated user or a changed role takes effect immediately.
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const usersRepository = require('../modules/users/repository');

const BEARER_PREFIX = 'Bearer ';

function unauthenticated() {
  return new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue');
}

function readUserIdFromToken(header) {
  if (!header || !header.startsWith(BEARER_PREFIX)) {
    throw unauthenticated();
  }
  try {
    // Only HS256 is accepted, so a token signed with "none" or another algorithm fails.
    const payload = jwt.verify(header.slice(BEARER_PREFIX.length), config.jwtSecret, { algorithms: ['HS256'] });
    return Number(payload.sub);
  } catch {
    // Expired, tampered or malformed: the client only needs to know "sign in again".
    throw unauthenticated();
  }
}

const authenticate = asyncHandler(async (req, res, next) => {
  const userId = readUserIdFromToken(req.get('authorization'));
  const user = Number.isSafeInteger(userId) ? await usersRepository.findUserById(userId) : null;
  if (!user || !user.isActive) {
    throw unauthenticated();
  }
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  next();
});

module.exports = authenticate;
