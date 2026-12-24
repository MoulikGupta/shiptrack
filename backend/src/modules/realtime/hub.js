// Fans database notifications out to every open browser stream (A-10).
// One database connection LISTENs for the whole process (not one per browser), started when the first
// browser connects. Every API instance listens, so a change made through any instance reaches all.
const { setInterval, clearInterval } = require('node:timers');
const { pool } = require('../../db/pool');
const logger = require('../../utils/logger');
const { CHANNEL } = require('./events');

const HEARTBEAT_MS = 25 * 1000; // a comment line keeps proxies from closing a quiet connection
const RECONNECT_MS = [1000, 2000, 5000, 10000, 30000];

const streams = new Set(); // open Express responses
let listener = null; // the pool client that LISTENs
let connecting = null;
let heartbeat = null;
let stopped = false;
let failures = 0;

function send(res, text) {
  res.write(text);
}

function broadcast(rawMessage) {
  let event;
  try {
    event = JSON.parse(rawMessage);
  } catch (err) {
    logger.warn({ err }, 'Ignoring a live update that is not JSON');
    return;
  }
  // Server-Sent Events format: "event:" names it, "data:" carries one line of JSON, blank line ends it.
  const text = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of streams) send(res, text);
}

async function connect() {
  const client = await pool.connect();
  client.on('notification', (message) => broadcast(message.payload));
  // A broken connection: give it back as broken and open a new one after a pause.
  client.on('error', (err) => {
    logger.warn({ err }, 'Live updates: database connection lost');
    client.release(err);
    listener = null;
    scheduleReconnect();
  });
  await client.query(`LISTEN ${CHANNEL}`);
  listener = client;
  failures = 0;
}

function scheduleReconnect() {
  if (stopped || streams.size === 0) return;
  const delay = RECONNECT_MS[Math.min(failures, RECONNECT_MS.length - 1)];
  failures += 1;
  setTimeout(() => {
    ensureListening().catch((err) => logger.warn({ err }, 'Live updates: reconnect failed'));
  }, delay).unref();
}

function ensureListening() {
  if (listener) return Promise.resolve();
  connecting ??= connect()
    .catch((err) => {
      scheduleReconnect();
      throw err;
    })
    .finally(() => {
      connecting = null;
    });
  return connecting;
}

/** Adds an open stream. The response must already have its event-stream headers. */
async function addStream(res) {
  stopped = false;
  streams.add(res);
  heartbeat ??= setInterval(() => {
    for (const stream of streams) send(stream, ': ping\n\n');
  }, HEARTBEAT_MS).unref();
  await ensureListening();
}

function removeStream(res) {
  streams.delete(res);
}

/** Ends every stream and stops listening: on shutdown, and after tests. */
async function stop() {
  stopped = true;
  for (const res of streams) res.end();
  streams.clear();
  clearInterval(heartbeat);
  heartbeat = null;
  await connecting?.catch(() => {});
  if (listener) {
    const client = listener;
    listener = null;
    await client.query(`UNLISTEN ${CHANNEL}`).catch(() => {});
    client.release();
  }
}

module.exports = { addStream, removeStream, stop, HEARTBEAT_MS, streamCount: () => streams.size };
