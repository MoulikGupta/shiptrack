// All SQL for the audit log (A-02). Only INSERT and SELECT: the log is append-only.
const { query } = require('../../db/pool');

const pool = { query };

/** @param db a transaction client (or the pool for a change that has no transaction, e.g. a failed login) */
async function insertEntry(db, { actorId, apiKeyId, action, entityType, entityId, before, after, requestId, ip }) {
  await db.query(
    `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, request_id, ip, api_key_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actorId,
      action,
      entityType,
      entityId,
      before === undefined ? null : JSON.stringify(before),
      after === undefined ? null : JSON.stringify(after),
      requestId,
      ip,
      apiKeyId ?? null,
    ],
  );
}

function buildWhere({ entityType, entityId, actorId, action, from, to }, timeZone) {
  const conditions = [];
  const params = [];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (entityType) conditions.push(`a.entity_type = ${addParam(entityType)}`);
  if (entityId) conditions.push(`a.entity_id = ${addParam(entityId)}`);
  if (actorId) conditions.push(`a.actor_id = ${addParam(actorId)}`);
  if (action) conditions.push(`a.action = ${addParam(action)}`);
  // Calendar days in APP_TIMEZONE, both ends inclusive, like the shipments list.
  if (from || to) {
    const tz = addParam(timeZone);
    if (from) conditions.push(`a.created_at >= (${addParam(from)}::date)::timestamp AT TIME ZONE ${tz}`);
    if (to) conditions.push(`a.created_at < ((${addParam(to)}::date) + 1)::timestamp AT TIME ZONE ${tz}`);
  }
  return { where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

/** @returns {Promise<{ rows: object[], total: number }>} one page, newest first */
async function listEntries(filters, timeZone, db = pool) {
  const { page, pageSize } = filters;
  const { where, params } = buildWhere(filters, timeZone);
  const countResult = await db.query(`SELECT count(*)::int AS total FROM audit_logs a ${where}`, params);
  const pageResult = await db.query(
    `SELECT a.id::int AS id, a.action, a.entity_type AS "entityType", a.entity_id::int AS "entityId",
            CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id::int, 'name', u.name) END AS actor,
            CASE WHEN k.id IS NULL THEN NULL ELSE json_build_object('id', k.id::int, 'name', k.name) END AS "apiKey",
            a.before_data AS before, a.after_data AS after,
            a.request_id AS "requestId", host(a.ip) AS ip, a.created_at AS "createdAt"
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN api_keys k ON k.id = a.api_key_id
       ${where}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { rows: pageResult.rows, total: countResult.rows[0].total };
}

module.exports = { insertEntry, listEntries };
