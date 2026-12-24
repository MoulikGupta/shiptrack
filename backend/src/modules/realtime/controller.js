// Live updates (A-10): a ticket for the signed-in user, then the event stream itself.
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const usersRepository = require('../users/repository');
const tickets = require('./tickets');
const hub = require('./hub');

function createTicket(req, res) {
  res.status(201).json({ data: tickets.issueTicket(req.user.id) });
}

async function stream(req, res) {
  const userId = tickets.useTicket(req.query.ticket);
  const user = userId ? await usersRepository.findUserById(userId) : null;
  if (!user?.isActive) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Stream ticket is invalid or expired');
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // tells Nginx not to hold the events back
  });
  req.on('close', () => hub.removeStream(res));
  // The headers are sent, so a database problem can no longer become an error response: the stream
  // stays open and the hub keeps trying to listen.
  await hub.addStream(res).catch((err) => logger.warn({ err }, 'Live updates: could not start listening'));
  // Sent once the database LISTEN is active: from here on no change is missed.
  res.write(': connected\n\n');
}

module.exports = { createTicket, stream };
