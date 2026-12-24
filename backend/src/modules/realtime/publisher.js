// Announces a change to every API instance (A-10) with Postgres NOTIFY.
// Call it with the transaction client of the change: Postgres delivers the notification only when
// the transaction commits, so a rolled-back change never shows up in anyone's browser.
const { CHANNEL } = require('./events');
const webhookOutbox = require('../webhooks/repository');

/**
 * @param db transaction client of the change
 * @param {string} type one of LIVE_EVENTS
 * @param {object} payload minimal facts: ids, number, status, who — never consignee, remarks or files
 * @param {{ id: number, name: string }} actor the signed-in user who made the change
 */
async function publish(db, type, payload, actor) {
  // apiKeyId (A-15): a partner's key acted in its creator's name; the creator should still be told.
  const message = JSON.stringify({
    type,
    ...payload,
    actorId: actor.id,
    actorName: actor.name,
    apiKeyId: actor.apiKeyId ?? null,
  });
  await db.query('SELECT pg_notify($1, $2)', [CHANNEL, message]);
  // A-14: the same change goes to the webhook outbox, in the same transaction (transactional outbox).
  await webhookOutbox.enqueue(db, type, payload);
}

module.exports = { publish };
