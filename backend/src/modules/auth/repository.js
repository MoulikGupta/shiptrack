// All SQL for refresh tokens (A-11). Only SHA-256 hashes are stored, never the tokens themselves.
// Functions take `db`: a transaction client, or the pool for a single statement.

/** @returns {Promise<number>} the new row's id */
async function insertRefreshToken(db, { userId, tokenHash, expiresAt }) {
  const { rows } = await db.query(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3) RETURNING id::int AS id',
    [userId, tokenHash, expiresAt],
  );
  return rows[0].id;
}

/** Locks the row until the transaction ends, so one token can only be swapped once. */
async function lockByHash(client, tokenHash) {
  const { rows } = await client.query(
    `SELECT id::int AS id, user_id::int AS "userId", expires_at AS "expiresAt",
            revoked_at AS "revokedAt", replaced_by::int AS "replacedBy"
       FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

/** The used token is revoked and points at the one that replaced it (rotation). */
async function markReplaced(client, id, replacedBy) {
  await client.query('UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1', [id, replacedBy]);
}

/**
 * Revokes the token and every token that replaced it after it: the live end of one sign-in's chain.
 * Used when an already used token comes back, which means someone else has a copy.
 * @returns {Promise<number>} how many tokens were still active
 */
async function revokeChainFrom(db, id) {
  const { rowCount } = await db.query(
    `WITH RECURSIVE chain AS (
       SELECT id, replaced_by FROM refresh_tokens WHERE id = $1
       UNION ALL
       SELECT t.id, t.replaced_by FROM refresh_tokens t JOIN chain c ON t.id = c.replaced_by
     )
     UPDATE refresh_tokens SET revoked_at = now()
      WHERE id IN (SELECT id FROM chain) AND revoked_at IS NULL`,
    [id],
  );
  return rowCount;
}

/** Sign-out: revokes this one token if it is still active. */
async function revokeByHash(db, tokenHash) {
  await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
    tokenHash,
  ]);
}

/** @returns {Promise<number|null>} the id of this user's token with that hash, if still active */
async function findActiveId(db, userId, tokenHash) {
  const { rows } = await db.query(
    `SELECT id::int AS id FROM refresh_tokens
      WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL AND expires_at > now()`,
    [userId, tokenHash],
  );
  return rows[0]?.id ?? null;
}

/**
 * Signs the user out everywhere except the session with keepId (null: everywhere).
 * @returns {Promise<number>} how many sessions were ended
 */
async function revokeAllForUserExcept(db, userId, keepId) {
  const { rowCount } = await db.query(
    `UPDATE refresh_tokens SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL AND id IS DISTINCT FROM $2`,
    [userId, keepId],
  );
  return rowCount;
}

/** Clean-up at sign-in: a user's expired tokens are of no further use. */
async function deleteExpiredForUser(db, userId) {
  await db.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at < now()', [userId]);
}

module.exports = {
  insertRefreshToken,
  lockByHash,
  markReplaced,
  revokeChainFrom,
  revokeByHash,
  findActiveId,
  revokeAllForUserExcept,
  deleteExpiredForUser,
};
