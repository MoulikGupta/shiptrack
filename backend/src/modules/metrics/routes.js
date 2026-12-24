// GET /metrics in Prometheus text format (A-08). Not under /api, so Nginx (which proxies only /api/)
// never exposes it; the server also answers only requests from this machine or a private network
// (a Prometheus container in the same Docker network), as a second lock.
const net = require('node:net');
const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const { registry } = require('./metrics');

const PRIVATE_V4 = [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
];

function ipv4ToNumber(ip) {
  return ip.split('.').reduce((total, part) => total * 256 + Number(part), 0);
}

/** @returns {boolean} true for loopback and private addresses (IPv4, IPv6 and IPv4-mapped IPv6) */
function isInternalAddress(address = '') {
  const ip = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
  if (net.isIPv4(ip)) {
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (ipv4ToNumber(ip) & mask) >>> 0 === (ipv4ToNumber(base) & mask) >>> 0;
    });
  }
  // ::1 loopback, fc00::/7 unique local addresses.
  return ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(ip);
}

function createMetricsRoutes() {
  const router = express.Router();
  router.get(
    '/',
    asyncHandler(async (req, res, next) => {
      // The socket's address, not X-Forwarded-For: a header can be faked. From outside, the route
      // answers exactly like one that does not exist.
      if (!isInternalAddress(req.socket.remoteAddress)) {
        next();
        return;
      }
      res.set('Content-Type', registry.contentType).send(await registry.metrics());
    }),
  );
  return router;
}

module.exports = { createMetricsRoutes, isInternalAddress };
