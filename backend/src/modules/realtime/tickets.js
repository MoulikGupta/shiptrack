// Stream tickets (A-10). A browser's EventSource cannot send an Authorization header, so the page
// first asks for a ticket with its normal token, then opens /api/stream?ticket=… . A ticket works
// once and only for 30 seconds, so a ticket that ends up in a log or browser history is useless.
// Kept in this process's memory: enough for one API instance (ARCHITECTURE §11); several instances
// would need a shared store (e.g. a table).
const crypto = require('node:crypto');

const TICKET_TTL_MS = 30 * 1000;
const TICKET_BYTES = 32;
const tickets = new Map(); // ticket -> { userId, expiresAt }

function removeExpired(now) {
  for (const [ticket, entry] of tickets) {
    if (entry.expiresAt <= now) tickets.delete(ticket);
  }
}

/** @returns {{ ticket: string, expiresAt: Date }} */
function issueTicket(userId) {
  const now = Date.now();
  removeExpired(now); // keeps the map small without a timer
  const ticket = crypto.randomBytes(TICKET_BYTES).toString('base64url');
  const expiresAt = new Date(now + TICKET_TTL_MS);
  tickets.set(ticket, { userId, expiresAt: expiresAt.getTime() });
  return { ticket, expiresAt };
}

/** @returns {number|null} the user id, once; null for an unknown, used or expired ticket */
function useTicket(ticket) {
  const entry = tickets.get(ticket);
  tickets.delete(ticket);
  return entry && entry.expiresAt > Date.now() ? entry.userId : null;
}

module.exports = { issueTicket, useTicket, TICKET_TTL_MS };
