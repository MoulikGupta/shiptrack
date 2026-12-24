import { request } from './client';

// Outbound webhooks (A-14), admin only.

/** GET /api/webhooks → { data: WebhookEndpoint[] } (never the secret) */
export function listWebhooks() {
  return request('GET', '/webhooks');
}

/** POST /api/webhooks @param {{ url: string, events: string[] }} input → { data: endpoint & { secret } } */
export function createWebhook(input) {
  return request('POST', '/webhooks', { body: input });
}

/** PATCH /api/webhooks/:id @param {{ isActive?: boolean, events?: string[] }} changes */
export function updateWebhook(id, changes) {
  return request('PATCH', `/webhooks/${encodeURIComponent(id)}`, { body: changes });
}

/** DELETE /api/webhooks/:id (its queued deliveries go too) */
export function deleteWebhook(id) {
  return request('DELETE', `/webhooks/${encodeURIComponent(id)}`);
}

/** GET /api/webhooks/:id/deliveries → { data: Delivery[], meta } newest first */
export function listDeliveries(id, params) {
  return request('GET', `/webhooks/${encodeURIComponent(id)}/deliveries`, { query: params });
}

/** POST /api/webhooks/deliveries/:id/redeliver → { data: Delivery } queued again */
export function redeliverWebhook(deliveryId) {
  return request('POST', `/webhooks/deliveries/${encodeURIComponent(deliveryId)}/redeliver`);
}
