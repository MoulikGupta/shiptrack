// SSRF protection for outbound webhooks (ADVANCED_TRACK A-14). An admin types the URL, so without this
// the server could be made to call itself, the cloud metadata service (169.254.169.254) or machines on
// the private network. Rules: https only, no user:password in the URL, and every address the host name
// resolves to must be a public one. The connection then goes to the address that was checked (see
// safeLookup), so a DNS answer that changes between the check and the connection cannot slip through.
const dns = require('node:dns');
const net = require('node:net');
const { URL } = require('node:url');

// Ranges that are not "the public internet" (IANA special-purpose registries, simplified).
const BLOCKED = new net.BlockList();
[
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, incl. the cloud metadata service
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, incl. broadcast
].forEach(([address, prefix]) => BLOCKED.addSubnet(address, prefix, 'ipv4'));
[
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
].forEach(([address, prefix]) => BLOCKED.addSubnet(address, prefix, 'ipv6'));

const MAPPED_V4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/** @returns {boolean} true only for a public unicast IPv4 or IPv6 address */
function isPublicAddress(address) {
  const mapped = MAPPED_V4.exec(address);
  const ip = mapped ? mapped[1] : address;
  const family = net.isIP(ip);
  if (family === 0) return false;
  return !BLOCKED.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Checks a webhook URL without the network: https, no credentials, and an IP written in the URL must be
 * public. Host names are checked when resolved (safeLookup), because what they resolve to can change.
 * @returns {string|null} the problem, or null when the URL is acceptable
 */
function urlProblem(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return 'Enter a full URL, e.g. https://partner.example.com/shiptrack';
  }
  if (url.protocol !== 'https:') return 'The URL must start with https://';
  if (url.username || url.password) return 'The URL must not contain a user name or password';
  const host = url.hostname.replace(/^\[|\]$/g, ''); // IPv6 literals are written in brackets
  if (net.isIP(host) && !isPublicAddress(host)) return 'The URL points to a private or local address';
  if (host === 'localhost' || host.endsWith('.localhost')) return 'The URL points to a private or local address';
  return null;
}

/**
 * dns.lookup replacement for https.request: resolves every address and refuses the connection if any
 * of them is not public (a name with one public and one private address is refused as a whole).
 */
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) {
      callback(err);
      return;
    }
    const blocked = addresses.find(({ address }) => !isPublicAddress(address));
    if (blocked || addresses.length === 0) {
      const error = new Error(`Refused: ${hostname} resolves to a private or local address`);
      error.code = 'EBLOCKEDADDRESS';
      callback(error);
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
}

module.exports = { isPublicAddress, urlProblem, safeLookup };
