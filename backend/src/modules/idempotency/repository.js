// All SQL for idempotency keys (A-04). Every function takes the transaction client of the write
// it protects, so the key and the write are saved together or not at all.

const KEY_LIFETIME = '24 hours';

/**
 * Claims the key for this request. If another request holds the same key and has not finished,
 * PostgreSQL makes this INSERT wait until that transaction ends (primary key), so the same work
 * never runs twice at the same time.
 * @returns {Promise<boolean>} true when this request got the key, false when it was already used
 */
async function reserveKey(client, { userId, key, methodPath, requestHash }) {
  // A key older than 24 hours counts as unused: remove it first.
  await client.query(
    `DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND created_at < now() - interval '${KEY_LIFETIME}'`,
    [userId, key],
  );
  // The answer is not known yet; saveResponse fills it in before the transaction commits.
  const { rowCount } = await client.query(
    `INSERT INTO idempotency_keys (user_id, key, method_path, request_hash, response_status, response_body)
     VALUES ($1, $2, $3, $4, 0, 'null'::jsonb)
     ON CONFLICT (user_id, key) DO NOTHING`,
    [userId, key, methodPath, requestHash],
  );
  return rowCount === 1;
}

/** @returns {Promise<{ methodPath, requestHash, responseStatus, responseBody }>} the stored answer */
async function findKey(client, userId, key) {
  const { rows } = await client.query(
    `SELECT method_path AS "methodPath", request_hash AS "requestHash",
            response_status AS "responseStatus", response_body AS "responseBody"
       FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
    [userId, key],
  );
  return rows[0];
}

async function saveResponse(client, { userId, key, status, body }) {
  await client.query(
    'UPDATE idempotency_keys SET response_status = $3, response_body = $4 WHERE user_id = $1 AND key = $2',
    [userId, key, status, JSON.stringify(body)],
  );
}

/** @returns {Promise<number>} how many expired keys were removed */
async function deleteExpiredKeys(db) {
  const { rowCount } = await db.query(
    `DELETE FROM idempotency_keys WHERE created_at < now() - interval '${KEY_LIFETIME}'`,
  );
  return rowCount;
}

module.exports = { reserveKey, findKey, saveResponse, deleteExpiredKeys };
