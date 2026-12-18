// User management rules (IMPLEMENTATION.md F-02, ARCHITECTURE.md §6.3).
const bcrypt = require('bcryptjs');
const config = require('../../config/env');
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const { ROLES } = require('./roles');
const repository = require('./repository');

function listUsers() {
  return repository.listUsers();
}

async function createUser({ name, email, password, role }) {
  const passwordHash = await bcrypt.hash(password, config.bcryptCost);
  const user = await repository.insertUser({ name, email, passwordHash, role });
  if (!user) {
    throw new AppError(409, 'CONFLICT', 'A user with this email already exists', [
      { field: 'email', message: 'A user with this email already exists' },
    ]);
  }
  return user;
}

/**
 * Changes name, role and/or active flag.
 * Rules: an admin cannot change their own role or active flag, and at least one active admin must remain.
 * @param {number} id user to change
 * @param {{ name?: string, role?: string, isActive?: boolean }} changes
 * @param {{ id: number }} actor the signed-in admin
 */
async function updateUser(id, changes, actor) {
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

    return repository.updateUserFields(client, id, changes);
  });
}

module.exports = { listUsers, createUser, updateUser };
