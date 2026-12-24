// Sign-in and sessions (IMPLEMENTATION.md F-01 §5, ADVANCED_TRACK A-11).
// A session is a short access token (JWT, 15 min, kept in the page's memory) plus a refresh token
// (random, 7 days, httpOnly cookie) that is swapped for a new one on every use (rotation).
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../../config/env');
const AppError = require('../../utils/AppError');
const usersRepository = require('../users/repository');
const { pool } = require('../../db/pool');
const { withTransaction } = require('../../db/transaction');
const repository = require('./repository');
const { REFRESH_TTL_MS } = require('./refreshCookie');
const logger = require('../../utils/logger');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');

// Same message for every failure, so an attacker cannot tell which emails exist.
const INVALID_CREDENTIALS = 'Invalid email or password';
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const SESSION_ENDED = 'Please sign in to continue';
// Lockout (A-11): this many failed sign-ins in a row lock the account for LOCK_MINUTES.
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const REFRESH_TOKEN_BYTES = 32;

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

// Why a sign-in failed, for admins in the audit log only; the client always gets the same message.
function failureReason(user, passwordMatches) {
  if (!user) return 'unknown_email';
  if (!user.isActive) return 'inactive_user';
  return passwordMatches ? null : 'wrong_password';
}

// A-02: failed sign-ins and lockouts are logged. The typed email and password are never stored (a
// password typed into the email box would otherwise end up in the log); a known account is linked by id.
async function recordAuthEvent(action, user, after, context) {
  try {
    await audit.record(pool, context, { action, entityType: ENTITY_TYPES.USER, entityId: user?.id ?? null, after });
  } catch (err) {
    // Logging must not change the answer the user gets.
    logger.warn({ err }, 'Could not record a sign-in event');
  }
}

function lockedError(lockedUntil) {
  const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / MS_PER_MINUTE));
  return new AppError(
    423,
    'ACCOUNT_LOCKED',
    `Too many failed sign-ins. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
  );
}

const sessionEnded = () => new AppError(401, 'UNAUTHENTICATED', SESSION_ENDED);
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Claims: sub (user id) and role only (IMPLEMENTATION.md §10.2).
function signAccessToken(user) {
  const token = jwt.sign({ role: user.role }, config.jwtSecret, {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: config.jwtExpiresIn,
  });
  const { exp } = jwt.decode(token);
  return { token, expiresAt: new Date(exp * MS_PER_SECOND).toISOString() };
}

/** Creates and stores a new refresh token. @returns {Promise<{ id: number, token: string }>} */
async function issueRefreshToken(db, userId) {
  const token = crypto.randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  const id = await repository.insertRefreshToken(db, {
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  return { id, token };
}

/**
 * @param context audit facts from audit.contextFrom(req) (A-02)
 * @returns {Promise<{ token, expiresAt, user, refreshToken }>} refreshToken goes into the cookie, not the body
 */
async function login(email, password, context) {
  const user = await usersRepository.findUserForLogin(email);
  // A locked account is refused before the password is even checked, so guessing gains nothing.
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    await recordAuthEvent(AUDIT_ACTIONS.LOGIN_FAILED, user, { reason: 'locked' }, context);
    throw lockedError(user.lockedUntil);
  }
  const hash = user ? user.passwordHash : await getDummyHash();
  const passwordMatches = await bcrypt.compare(password, hash);

  const reason = failureReason(user, passwordMatches);
  if (reason) {
    await recordAuthEvent(AUDIT_ACTIONS.LOGIN_FAILED, user, { reason }, context);
    const lockedUntil = user
      ? await usersRepository.recordLoginFailure(user.id, MAX_FAILED_LOGINS, LOCK_MINUTES)
      : null;
    if (lockedUntil) {
      await recordAuthEvent(AUDIT_ACTIONS.ACCOUNT_LOCKED, user, { minutes: LOCK_MINUTES }, context);
      throw lockedError(lockedUntil);
    }
    throw new AppError(401, 'UNAUTHENTICATED', INVALID_CREDENTIALS);
  }

  await usersRepository.updateLastLogin(user.id);
  await repository.deleteExpiredForUser(pool, user.id);
  const refresh = await issueRefreshToken(pool, user.id);
  return { ...signAccessToken(user), user: toPublicUser(user), refreshToken: refresh.token };
}

/**
 * Swaps a refresh token for a new access token and a new refresh token (rotation, A-11).
 * A token that was already swapped is a copy in someone else's hands: the whole chain is revoked,
 * so the thief and the real user are both signed out, and the event is audited.
 * @returns {Promise<{ token, expiresAt, user, refreshToken }>}
 */
async function refresh(rawToken, context) {
  if (!rawToken) throw sessionEnded();
  // The transaction must commit even when the answer is 401 (the revocation has to stick),
  // so the outcome is returned and the error thrown afterwards.
  const outcome = await withTransaction(async (client) => {
    const row = await repository.lockByHash(client, hashToken(rawToken));
    if (!row) return null;
    if (row.revokedAt) {
      if (row.replacedBy) {
        const revoked = await repository.revokeChainFrom(client, row.id);
        await audit.record(client, context, {
          action: AUDIT_ACTIONS.REFRESH_REUSE,
          entityType: ENTITY_TYPES.USER,
          entityId: row.userId,
          after: { sessionsRevoked: revoked },
        });
      }
      return null;
    }
    if (row.expiresAt <= new Date()) return null;
    const user = await usersRepository.findUserById(row.userId);
    if (!user?.isActive) return null;
    const next = await issueRefreshToken(client, user.id);
    await repository.markReplaced(client, row.id, next.id);
    return { user, refreshToken: next.token };
  });
  if (!outcome) throw sessionEnded();
  return { ...signAccessToken(outcome.user), user: toPublicUser(outcome.user), refreshToken: outcome.refreshToken };
}

/** Sign-out ends the session on the server too: the refresh token stops working. */
async function logout(rawToken) {
  if (rawToken) await repository.revokeByHash(pool, hashToken(rawToken));
}

/**
 * Changes the signed-in user's password (A-11) and signs out their other sessions; the session
 * that made the change (its refresh cookie) stays signed in.
 * @param {{ currentPassword: string, newPassword: string }} body
 * @param {string|null} rawToken this browser's refresh token, if any
 */
async function changePassword(user, { currentPassword, newPassword }, rawToken, context) {
  const currentHash = await usersRepository.findPasswordHash(user.id);
  if (!(await bcrypt.compare(currentPassword, currentHash))) {
    const message = 'Current password is incorrect';
    throw new AppError(400, 'VALIDATION_ERROR', message, [{ field: 'currentPassword', message }]);
  }
  const newHash = await bcrypt.hash(newPassword, config.bcryptCost);
  await withTransaction(async (client) => {
    await usersRepository.updatePasswordHash(client, user.id, newHash);
    const keepId = rawToken ? await repository.findActiveId(client, user.id, hashToken(rawToken)) : null;
    const signedOut = await repository.revokeAllForUserExcept(client, user.id, keepId);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.PASSWORD_CHANGE,
      entityType: ENTITY_TYPES.USER,
      entityId: user.id,
      after: { otherSessionsSignedOut: signedOut },
    });
  });
}

module.exports = { login, refresh, logout, changePassword, MAX_FAILED_LOGINS, LOCK_MINUTES };
