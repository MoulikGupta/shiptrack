// All SQL for the users table (ARCHITECTURE.md §4.1). Rows come back in camelCase.
// password_hash is only selected where login needs it, so it cannot leak by accident.
const { query } = require('../../db/pool');
const { ROLES } = require('./roles');

const PUBLIC_COLUMNS = `id::int AS id, name, email, role, is_active AS "isActive"`;
// The User object of the API (ARCHITECTURE.md §6.3).
const LIST_COLUMNS = `${PUBLIC_COLUMNS}, last_login_at AS "lastLoginAt", created_at AS "createdAt"`;

// Whitelist: API field -> column. Only these can be changed by PATCH.
const EDITABLE_COLUMNS = { name: 'name', role: 'role', isActive: 'is_active' };

// Case-insensitive lookup; uses the unique index on lower(email).
async function findUserForLogin(email) {
  const { rows } = await query(
    `SELECT ${PUBLIC_COLUMNS}, password_hash AS "passwordHash", locked_until AS "lockedUntil"
       FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
  return rows[0] ?? null;
}

async function findUserById(id) {
  const { rows } = await query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/** A successful sign-in also clears the failed-sign-in count and any old lock (A-11). */
async function updateLastLogin(id) {
  await query('UPDATE users SET last_login_at = now(), failed_logins = 0, locked_until = NULL WHERE id = $1', [id]);
}

/**
 * Counts one failed sign-in (A-11). The failure that reaches maxFailures locks the account for
 * lockMinutes and starts the count again. One UPDATE, so two failures at the same moment both count.
 * @returns {Promise<Date|null>} the lock end when this failure locked the account, else null
 */
async function recordLoginFailure(id, maxFailures, lockMinutes) {
  const { rows } = await query(
    `UPDATE users SET
       failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
       locked_until  = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
     WHERE id = $1
     RETURNING CASE WHEN failed_logins = 0 THEN locked_until END AS "lockedUntil"`,
    [id, maxFailures, lockMinutes],
  );
  return rows[0]?.lockedUntil ?? null;
}

async function findPasswordHash(id) {
  const { rows } = await query('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [id]);
  return rows[0]?.passwordHash ?? null;
}

async function updatePasswordHash(client, id, passwordHash) {
  await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
}

// Admins first, then operators, then viewers; alphabetical inside each role.
async function listUsers() {
  const { rows } = await query(
    `SELECT ${LIST_COLUMNS} FROM users
      ORDER BY array_position(ARRAY['${ROLES.ADMIN}', '${ROLES.OPERATOR}', '${ROLES.VIEWER}'], role), lower(name), id`,
  );
  return rows;
}

/** @returns {Promise<object|null>} the new user, or null if the email is already taken */
/** @param [db] a transaction client (the audit entry is written in the same transaction) */
async function insertUser({ name, email, passwordHash, role }, db = { query }) {
  const { rows } = await db.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT ((lower(email))) DO NOTHING
     RETURNING ${LIST_COLUMNS}`,
    [name, email, passwordHash, role],
  );
  return rows[0] ?? null;
}

/**
 * Locks every active admin row until the transaction ends, so two admins
 * cannot demote each other at the same moment and leave none.
 * @returns {Promise<number[]>} ids of the active admins
 */
async function lockActiveAdmins(client) {
  const { rows } = await client.query(
    'SELECT id::int AS id FROM users WHERE role = $1 AND is_active ORDER BY id FOR UPDATE',
    [ROLES.ADMIN],
  );
  return rows.map((row) => row.id);
}

async function lockUser(client, id) {
  const { rows } = await client.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] ?? null;
}

async function updateUserFields(client, id, changes) {
  const fields = Object.keys(changes).filter((field) => field in EDITABLE_COLUMNS);
  const assignments = fields.map((field, index) => `${EDITABLE_COLUMNS[field]} = $${index + 2}`);
  const { rows } = await client.query(
    `UPDATE users SET ${assignments.join(', ')} WHERE id = $1 RETURNING ${LIST_COLUMNS}`,
    [id, ...fields.map((field) => changes[field])],
  );
  return rows[0];
}

module.exports = {
  findUserForLogin,
  findUserById,
  updateLastLogin,
  recordLoginFailure,
  findPasswordHash,
  updatePasswordHash,
  listUsers,
  insertUser,
  lockActiveAdmins,
  lockUser,
  updateUserFields,
};
