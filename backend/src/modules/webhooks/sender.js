// Sends one webhook over HTTPS (A-14). Never follows redirects (https.request does not), stops after
// 5 seconds, and only reads a little of the answer: the status code is what counts.
const crypto = require('node:crypto');
const https = require('node:https');
const { urlProblem, safeLookup } = require('./addressGuard');

const TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 4096;

/** "sha256=<hex>" — HMAC-SHA256 of the exact body bytes with the endpoint's secret. */
function signBody(secret, body) {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
}

/**
 * @param {{ url: string, secret: string, body: string, deliveryId: number, eventType: string }} delivery
 * @returns {Promise<{ statusCode: number }>} any HTTP answer; rejects when there is none
 */
function sendWebhook({ url, secret, body, deliveryId, eventType }) {
  // Checked again at send time: the stored URL may predate a rule change.
  const problem = urlProblem(url);
  if (problem) return Promise.reject(new Error(problem));
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: 'POST',
      lookup: safeLookup,
      timeout: TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'ShipTrack-Webhooks/1',
        'X-ShipTrack-Event': eventType,
        'X-ShipTrack-Delivery-Id': String(deliveryId),
        'X-ShipTrack-Signature': signBody(secret, body),
      },
    });
    request.on('timeout', () => request.destroy(new Error(`No answer within ${TIMEOUT_MS / 1000} s`)));
    request.on('error', reject);
    request.on('response', (response) => {
      let received = 0;
      response.on('data', (chunk) => {
        received += chunk.length;
        if (received > MAX_RESPONSE_BYTES) response.destroy(); // we do not need the body
      });
      response.on('close', () => resolve({ statusCode: response.statusCode }));
    });
    request.end(body);
  });
}

module.exports = { sendWebhook, signBody, TIMEOUT_MS };
