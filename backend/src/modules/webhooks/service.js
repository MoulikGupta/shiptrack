// Outbound webhooks (ADVANCED_TRACK A-14): admins manage endpoints and see deliveries.
const crypto = require('node:crypto');
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');
const repository = require('./repository');
const { urlProblem } = require('./addressGuard');

const notFound = () => new AppError(404, 'NOT_FOUND', 'Webhook endpoint not found');

function listEndpoints() {
  return repository.listEndpoints();
}

/** @returns the endpoint plus `secret`, shown this once */
async function createEndpoint({ url, events }, user, context) {
  const problem = urlProblem(url);
  if (problem) throw new AppError(400, 'VALIDATION_ERROR', problem, [{ field: 'url', message: problem }]);
  const secret = `whsec_${crypto.randomBytes(32).toString('base64url')}`;
  const id = await withTransaction(async (client) => {
    const newId = await repository.insertEndpoint(client, { url, secret, events, createdBy: user.id });
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.WEBHOOK_CREATE,
      entityType: ENTITY_TYPES.WEBHOOK,
      entityId: newId,
      after: { url, events }, // never the secret
    });
    return newId;
  });
  return { ...(await repository.findEndpoint(id)), secret };
}

async function updateEndpoint(id, changes, context) {
  await withTransaction(async (client) => {
    const before = await repository.findEndpoint(id, client);
    if (!before) throw notFound();
    await repository.updateEndpoint(client, id, changes);
    const after = await repository.findEndpoint(id, client);
    const view = ({ isActive, events }) => ({ isActive, events });
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.WEBHOOK_UPDATE,
      entityType: ENTITY_TYPES.WEBHOOK,
      entityId: id,
      ...audit.changedFields(view(before), view(after)),
    });
  });
  return repository.findEndpoint(id);
}

/** Deletes the endpoint and its queue (pending deliveries are dropped). */
async function deleteEndpoint(id, context) {
  await withTransaction(async (client) => {
    const before = await repository.findEndpoint(id, client);
    if (!before) throw notFound();
    await repository.deleteEndpoint(client, id);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.WEBHOOK_DELETE,
      entityType: ENTITY_TYPES.WEBHOOK,
      entityId: id,
      before: { url: before.url, events: before.events },
    });
  });
}

async function listDeliveries(endpointId, paging) {
  if (!(await repository.findEndpoint(endpointId))) throw notFound();
  return repository.listDeliveries(endpointId, paging);
}

/** Queues a delivered or failed delivery again (409 while it is still pending). */
async function redeliver(deliveryId, context) {
  await withTransaction(async (client) => {
    const delivery = await repository.findDelivery(deliveryId, client);
    if (!delivery) throw new AppError(404, 'NOT_FOUND', 'Delivery not found');
    if (delivery.status === 'pending') {
      throw new AppError(409, 'CONFLICT', 'This delivery is still queued; wait for it to finish or fail');
    }
    await repository.resetForRedelivery(client, deliveryId);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.WEBHOOK_REDELIVER,
      entityType: ENTITY_TYPES.WEBHOOK,
      entityId: delivery.endpointId,
      after: { deliveryId, eventType: delivery.eventType, previousStatus: delivery.status },
    });
  });
  return repository.findDelivery(deliveryId);
}

module.exports = { listEndpoints, createEndpoint, updateEndpoint, deleteEndpoint, listDeliveries, redeliver };
