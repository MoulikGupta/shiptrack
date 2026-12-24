// User management rules (IMPLEMENTATION.md F-02, ARCHITECTURE.md §6.3).
const bcrypt = require('bcryptjs');
const config = require('../../config/env');
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const { ROLES } = require('./roles');
const repository = require('./repository');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');

function listUsers() {
  return repository.listUsers();
}

/** @param context audit facts from audit.contextFrom(req) (A-02) */
async function createUser({ name, email, password, role }, context) {
  const passwordHash = await bcrypt.hash(password, config.bcryptCost);
  return withTransaction(async (client) => {
    const user = await repository.insertUser({ name, email, passwordHash, role }, client);
    if (!user) {
      throw new AppError(409, 'CONFLICT', 'A user with this email already exists', [
        { field: 'email', message: 'A user with this email already exists' },
      ]);
    }
    // The returned user has no password or hash; record() would drop them anyway.
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.USER_CREATE,
      entityType: ENTITY_TYPES.USER,
      entityId: user.id,
      after: user,
    });
    return user;
  });
}

// One entry per request, named after its most important change.
function updateAction(before, after) {
  if (before.isActive !== after.isActive) {
    return after.isActive ? AUDIT_ACTIONS.USER_REACTIVATE : AUDIT_ACTIONS.USER_DEACTIVATE;
  }
  if (before.role !== after.role) return AUDIT_ACTIONS.USER_ROLE_CHANGE;
  return AUDIT_ACTIONS.USER_UPDATE;
}

/**
 * Changes name, role and/or active flag.
 * Rules: an admin cannot change their own role or active flag, and at least one active admin must remain.
 * @param {number} id user to change
 * @param {{ name?: string, role?: string, isActive?: boolean }} changes
 * @param {{ id: number }} actor the signed-in admin
 * @param context audit facts from audit.contextFrom(req) (A-02)
 */
async function updateUser(id, changes, actor, context) {
  if (id === actor.id && ('role' in changes || 'isActive' in changes)) {
    const field = 'role' in changes ? 'role' : 'isActive';
    throw new AppError(409, 'CONFLICT', 'You cannot change your own role or deactivate yourself', [
      { field, message: 'You cannot change this for your own account' },
    ]);
  }

  return withTransaction(async (client) => {
    // Lock admins first (same order in every request, so no deadlock), then the target user.
    const activeAdminIds = await repository.lockActiveAdmins(client);
    // The actor may have been demoted by another admin a moment ago (we waited for that lock).
    if (!activeAdminIds.includes(actor.id)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
    }

    const user = await repository.lockUser(client, id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    const staysActiveAdmin = (changes.role ?? user.role) === ROLES.ADMIN && (changes.isActive ?? user.isActive);
    const adminsLeft = activeAdminIds.filter((adminId) => adminId !== id).length + (staysActiveAdmin ? 1 : 0);
    if (adminsLeft === 0) {
      throw new AppError(409, 'CONFLICT', 'At least one active admin must remain');
    }

    const updated = await repository.updateUserFields(client, id, changes);
    const { before, after } = audit.changedFields(user, updated);
    await audit.record(client, context, {
      action: updateAction(user, updated),
      entityType: ENTITY_TYPES.USER,
      entityId: id,
      before,
      after,
    });
    return updated;
  });
}

module.exports = { listUsers, createUser, updateUser };
