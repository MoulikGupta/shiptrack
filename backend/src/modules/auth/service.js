// Login logic (IMPLEMENTATION.md F-01 §5).
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../../config/env');
const AppError = require('../../utils/AppError');
const usersRepository = require('../users/repository');

// Same message for every failure, so an attacker cannot tell which emails exist.
const INVALID_CREDENTIALS = 'Invalid email or password';
const MS_PER_SECOND = 1000;

// When the email is unknown we still run one bcrypt compare against this hash,
// so the response takes about as long as a wrong password (no timing hint).
let dummyHashPromise;
function getDummyHash() {
  dummyHashPromise ??= bcrypt.hash('dummy-password-for-timing-only', config.bcryptCost);
  return dummyHashPromise;
}

function toPublicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

async function login(email, password) {
  const user = await usersRepository.findUserForLogin(email);
  const hash = user ? user.passwordHash : await getDummyHash();
  const passwordMatches = await bcrypt.compare(password, hash);

  if (!user || !user.isActive || !passwordMatches) {
    throw new AppError(401, 'UNAUTHENTICATED', INVALID_CREDENTIALS);
  }

  await usersRepository.updateLastLogin(user.id);

  // Claims: sub (user id) and role only (IMPLEMENTATION.md §10.2).
  const token = jwt.sign({ role: user.role }, config.jwtSecret, {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: config.jwtExpiresIn,
  });
  const { exp } = jwt.decode(token);

  return {
    token,
    expiresAt: new Date(exp * MS_PER_SECOND).toISOString(),
    user: toPublicUser(user),
  };
}

module.exports = { login };
