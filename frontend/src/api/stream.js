import { request } from './client';

/**
 * POST /api/stream/ticket (A-10): a single-use ticket, valid 30 s, for opening the live update stream.
 * @returns {Promise<{ data: { ticket: string, expiresAt: string } }>}
 */
export function getStreamTicket() {
  return request('POST', '/stream/ticket');
}

/** URL for EventSource. The browser cannot send a token header there, so the ticket goes in the query. */
export function streamUrl(ticket) {
  return `/api/stream?ticket=${encodeURIComponent(ticket)}`;
}
