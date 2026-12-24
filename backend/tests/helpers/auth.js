// Test helper: creates real users in the test database and signs real tokens
// for them (ARCHITECTURE.md §4.3: no stub, no bypass flag).
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/env');
const { query } = require('../../src/db/pool');

const TEST_PASSWORD = 'Passw0rd-for-tests';
const createdUserIds = [];

/**
 * @param {'admin'|'operator'|'viewer'} role
 * @param {{ isActive?: boolean, email?: string }} [options]
 * @returns {Promise<{ user: object, password: string, token: string, authHeader: string }>}
 */
async function createTestUser(role, options = {}) {
  const email = options.email ?? `${role}.${Date.now()}.${Math.random().toString(36).slice(2)}@test.local`;
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, config.bcryptCost);
  const { rows } = await query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id, name, email, role`,
    [`Test ${role}`, email, passwordHash, role, options.isActive ?? true],
  );
  const user = rows[0];
  createdUserIds.push(user.id);
  const token = signToken(user);
  return { user, password: TEST_PASSWORD, token, authHeader: `Bearer ${token}` };
}

// Signs a token the same way the login endpoint does; options let tests make bad ones.
function signToken(user, { secret = config.jwtSecret, expiresIn = '1h' } = {}) {
  return jwt.sign({ role: user.role }, secret, { algorithm: 'HS256', subject: String(user.id), expiresIn });
}

// Call in afterAll so each test file leaves the database as it found it.
async function deleteTestUsers() {
  if (createdUserIds.length > 0) {
    // API keys (A-15) point at their creator; the app never deletes either, tests clean up both.
    await query('DELETE FROM api_keys WHERE created_by = ANY($1::bigint[])', [createdUserIds]);
    await query('DELETE FROM webhook_endpoints WHERE created_by = ANY($1::bigint[])', [createdUserIds]); // A-14
    await query('DELETE FROM users WHERE id = ANY($1::bigint[])', [createdUserIds.splice(0)]);
  }
}

module.exports = { createTestUser, signToken, deleteTestUsers, TEST_PASSWORD };
