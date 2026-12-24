// Audit log (ADVANCED_TRACK A-02): writing entries from other modules, and the admin list.
const config = require('../../config/env');
const repository = require('./repository');

// Any key that looks like a secret is dropped before saving, wherever it sits in the data.
const SECRET_KEY = /password|hash|token|secret|storagekey/i;

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !SECRET_KEY.test(key))
        .map(([key, inner]) => [key, redact(inner)]),
    );
  }
  return value;
}

/**
 * The request facts every entry carries. Controllers build it and pass it to the service.
 * @returns {{ actorId: number|null, requestId: string, ip: string }}
 */
function contextFrom(req) {
  // apiKeyId (A-15): set when a partner's key made the change; the actor is then the key's creator.
  return { actorId: req.user?.id ?? null, apiKeyId: req.apiKey?.id ?? null, requestId: req.id, ip: req.ip };
}

/**
 * Writes one entry. Call it with the transaction client of the change, so both commit or neither.
 * @param db transaction client (or pool when the change has no transaction)
 * @param {{ actorId, requestId, ip }} context from contextFrom(req)
 * @param {{ action: string, entityType: string, entityId?: number, before?: object, after?: object }} entry
 */
function record(db, context, { action, entityType, entityId = null, before, after }) {
  return repository.insertEntry(db, {
    ...context,
    action,
    entityType,
    entityId,
    before: before === undefined ? undefined : redact(before),
    after: after === undefined ? undefined : redact(after),
  });
}

/**
 * Only the fields that differ between two versions of a record, for a short before/after.
 * @param {string[]} [alwaysKeep] fields to keep even when equal (e.g. version)
 */
function changedFields(before, after, alwaysKeep = []) {
  const keys = Object.keys(after).filter(
    (key) => alwaysKeep.includes(key) || JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  return {
    before: Object.fromEntries(keys.map((key) => [key, before[key] ?? null])),
    after: Object.fromEntries(keys.map((key) => [key, after[key] ?? null])),
  };
}

async function listEntries(filters) {
  const { rows, total } = await repository.listEntries(filters, config.appTimezone);
  return {
    data: rows,
    meta: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) },
  };
}

module.exports = { record, contextFrom, changedFields, redact, listEntries };
