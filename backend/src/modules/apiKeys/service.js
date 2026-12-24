// Partner API keys (ADVANCED_TRACK A-15): admins create and revoke them; partners use them.
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');
const repository = require('./repository');
const { generateKey, readPrefix, matchesHash } = require('./keyFormat');

function listKeys() {
  return repository.listKeys();
}

/**
 * Creates a key. The full key is in the answer once; afterwards only its prefix is known.
 * @returns the key record plus `key`
 */
async function createKey({ name, scopes }, user, context) {
  const { key, prefix, hash } = generateKey();
  const id = await withTransaction(async (client) => {
    const newId = await repository.insertKey(client, { name, prefix, hash, scopes, createdBy: user.id });
    // Never the key or its hash in the audit log.
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.API_KEY_CREATE,
      entityType: ENTITY_TYPES.API_KEY,
      entityId: newId,
      after: { name, prefix, scopes },
    });
    return newId;
  });
  return { ...(await repository.findKeyById(id)), key };
}

/** Revokes a key at once (the next request with it gets 401). Revoking twice is not an error. */
async function revokeKey(id, context) {
  await withTransaction(async (client) => {
    const existing = await repository.findKeyById(id, client);
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'API key not found');
    if (await repository.revokeKey(client, id)) {
      await audit.record(client, context, {
        action: AUDIT_ACTIONS.API_KEY_REVOKE,
        entityType: ENTITY_TYPES.API_KEY,
        entityId: id,
        before: { name: existing.name, prefix: existing.prefix, scopes: existing.scopes },
      });
    }
  });
}

/**
 * Checks a presented key. Every failure gives the same answer, so a caller learns nothing about which
 * part was wrong (unknown prefix, wrong secret, revoked, creator deactivated).
 * @returns {Promise<{ id, name, scopes, userId }>}
 */
async function authenticateKey(presented) {
  const prefix = readPrefix(presented);
  const record = prefix ? await repository.findKeyForAuth(prefix) : null;
  if (!record || !matchesHash(presented, record.hash) || record.revokedAt || !record.creatorActive) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or revoked API key');
  }
  await repository.touchLastUsed(record.id);
  return { id: record.id, name: record.name, scopes: record.scopes, userId: record.userId };
}

module.exports = { listKeys, createKey, revokeKey, authenticateKey };
