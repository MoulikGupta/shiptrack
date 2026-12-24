// SQL for partner API keys (A-15). The hash leaves this file only for the comparison in the service.
const { query } = require('../../db/pool');

const pool = { query };

const KEY_COLUMNS = `
  k.id::int AS id, k.name, k.prefix, k.scopes,
  json_build_object('id', u.id::int, 'name', u.name) AS "createdBy",
  k.created_at AS "createdAt", k.last_used_at AS "lastUsedAt", k.revoked_at AS "revokedAt"`;

async function listKeys(db = pool) {
  const { rows } = await db.query(
    `SELECT ${KEY_COLUMNS} FROM api_keys k JOIN users u ON u.id = k.created_by ORDER BY k.created_at DESC, k.id DESC`,
  );
  return rows;
}

async function findKeyById(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${KEY_COLUMNS} FROM api_keys k JOIN users u ON u.id = k.created_by WHERE k.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** @returns {Promise<number>} the new id */
async function insertKey(client, { name, prefix, hash, scopes, createdBy }) {
  const { rows } = await client.query(
    `INSERT INTO api_keys (name, prefix, key_hash, scopes, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id`,
    [name, prefix, hash, scopes, createdBy],
  );
  return rows[0].id;
}

/** @returns {Promise<boolean>} true when this call revoked it (false: missing or already revoked) */
async function revokeKey(client, id) {
  const { rowCount } = await client.query(
    'UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
    [id],
  );
  return rowCount === 1;
}

/** Everything the key check needs, including whether its creator can still act. */
async function findKeyForAuth(prefix) {
  const { rows } = await query(
    `SELECT k.id::int AS id, k.name, k.key_hash AS hash, k.scopes, k.revoked_at AS "revokedAt",
            u.id::int AS "userId", u.is_active AS "creatorActive"
       FROM api_keys k JOIN users u ON u.id = k.created_by
      WHERE k.prefix = $1`,
    [prefix],
  );
  return rows[0] ?? null;
}

// One write per key per minute at most, not one per request.
const LAST_USED_RESOLUTION = '1 minute';

async function touchLastUsed(id) {
  await query(
    `UPDATE api_keys SET last_used_at = now()
      WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - $2::interval)`,
    [id, LAST_USED_RESOLUTION],
  );
}

module.exports = { listKeys, findKeyById, insertKey, revokeKey, findKeyForAuth, touchLastUsed };
