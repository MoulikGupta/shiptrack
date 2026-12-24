// SSRF guard and signing for outbound webhooks (ADVANCED_TRACK A-14). No network needed: blocked
// addresses are refused before any connection is made.
const crypto = require('node:crypto');
const dns = require('node:dns');
const { isPublicAddress, urlProblem, safeLookup } = require('../src/modules/webhooks/addressGuard');
const { sendWebhook, signBody } = require('../src/modules/webhooks/sender');

afterEach(() => jest.restoreAllMocks());

describe('isPublicAddress', () => {
  it.each([
    ['93.184.216.34', true],
    ['2606:4700::6810:84e5', true],
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.20.0.1', false],
    ['192.168.0.10', false],
    ['169.254.169.254', false], // cloud metadata service
    ['100.64.0.1', false],
    ['0.0.0.0', false],
    ['::1', false],
    ['fd00::1', false],
    ['fe80::1', false],
    ['::ffff:127.0.0.1', false], // IPv4-mapped loopback
    ['::ffff:93.184.216.34', true],
    ['not-an-ip', false],
  ])('%s → %s', (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});

describe('urlProblem', () => {
  it.each([
    ['https://hooks.partner.example/shiptrack', null],
    ['http://hooks.partner.example/x', 'The URL must start with https://'],
    ['ftp://hooks.partner.example/x', 'The URL must start with https://'],
    ['https://user:secret@hooks.partner.example/x', 'The URL must not contain a user name or password'],
    ['https://127.0.0.1/x', 'The URL points to a private or local address'],
    ['https://[::1]/x', 'The URL points to a private or local address'],
    ['https://169.254.169.254/latest/meta-data', 'The URL points to a private or local address'],
    ['https://localhost:4000/x', 'The URL points to a private or local address'],
    ['not a url', 'Enter a full URL, e.g. https://partner.example.com/shiptrack'],
  ])('%s → %s', (url, expected) => {
    expect(urlProblem(url)).toBe(expected);
  });
});

describe('safeLookup', () => {
  const fakeDns = (addresses) =>
    jest.spyOn(dns, 'lookup').mockImplementation((host, options, callback) => callback(null, addresses));

  it('passes a public address on', (done) => {
    fakeDns([{ address: '93.184.216.34', family: 4 }]);
    safeLookup('hooks.partner.example', {}, (err, address, family) => {
      expect(err).toBeNull();
      expect([address, family]).toEqual(['93.184.216.34', 4]);
      done();
    });
  });

  it('refuses a name that resolves to a private address, even next to a public one', (done) => {
    fakeDns([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ]);
    safeLookup('rebind.partner.example', {}, (err) => {
      expect(err.code).toBe('EBLOCKEDADDRESS');
      done();
    });
  });

  it('answers with the whole list when asked for all addresses', (done) => {
    const addresses = [{ address: '93.184.216.34', family: 4 }];
    fakeDns(addresses);
    safeLookup('hooks.partner.example', { all: true }, (err, result) => {
      expect(result).toEqual(addresses);
      done();
    });
  });
});

describe('sendWebhook', () => {
  const delivery = { secret: 's', body: '{}', deliveryId: 1, eventType: 'event.added' };

  it('never connects to a private address written in the URL', async () => {
    await expect(sendWebhook({ ...delivery, url: 'https://127.0.0.1:4000/x' })).rejects.toThrow(
      'The URL points to a private or local address',
    );
  });

  it('refuses a host name that resolves to a private address', async () => {
    jest
      .spyOn(dns, 'lookup')
      .mockImplementation((host, options, callback) => callback(null, [{ address: '192.168.1.9', family: 4 }]));

    await expect(sendWebhook({ ...delivery, url: 'https://intranet.partner.example/x' })).rejects.toThrow(
      /resolves to a private or local address/,
    );
  });
});

describe('signBody', () => {
  it('is sha256= plus the HMAC of the exact body with the secret', () => {
    const body = '{"id":"7","type":"event.added"}';
    const expected = crypto.createHmac('sha256', 'whsec_test').update(body).digest('hex');

    expect(signBody('whsec_test', body)).toBe(`sha256=${expected}`);
  });
});
