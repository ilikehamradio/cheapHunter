// Address checks: the hardened URL parse, and home-network vs public for the plain-http warning.
import { inspectUrl, isHomeHost, parseIPv4, parseIPv6, riskOf } from '../../src/lib/platform/homeNetwork';

describe('parsing', () => {
  test('IPv4: plain dotted decimal only', () => {
    expect(parseIPv4('192.168.50.20')).toEqual([192, 168, 50, 20]);
    expect(parseIPv4('0.0.0.0')).toEqual([0, 0, 0, 0]);
    for (const s of ['256.1.1.1', '1.2.3', '1.2.3.4.5', '01.2.3.4', '0x0a.0.0.1', '1.2.3.4 ', '', '1..2.3']) expect(parseIPv4(s), s).toBeNull();
  });

  test('IPv6: full, compressed and with a trailing IPv4', () => {
    expect(parseIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('0:0:0:0:0:0:0:1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('fe80::1:2')).toEqual([0xfe80, 0, 0, 0, 0, 0, 1, 2]);
    expect(parseIPv6('::ffff:192.168.50.1')).toEqual([0, 0, 0, 0, 0, 0xffff, 0xc0a8, 0x3201]);
    for (const s of [':::1', '1::2::3', '1:2:3:4:5:6:7:8:9', '12345::', 'g::1', '1:2:3:4:5:6:7', '::1.2.3']) expect(parseIPv6(s), s).toBeNull();
  });
});

describe('isHomeHost', () => {
  test.each([
    '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.254', '192.168.0.1', '192.168.255.255',
    '127.0.0.1', '127.8.9.10', '169.254.1.1', 'localhost', 'LOCALHOST',
    '[::1]', '[fe80::1]', '[febf::1]', '[fc00::1]', '[fd12:3456::1]',
  ])('%s is a home address', (h) => expect(isHomeHost(h)).toBe(true));

  test.each([
    '172.15.255.255', '172.32.0.1', '192.169.0.1', '11.0.0.1', '8.8.8.8', '203.0.113.5', '169.253.1.1',
    '100.64.0.1', '100.127.255.255', // CGNAT / Tailscale
    '0.0.0.0', '255.255.255.255',
    '[fec0::1]', '[fe00::1]', '[fe::1]', '[2001:db8::1]', '[::]', '[::ffff:c0a8:3201]', '[::ffff:7f00:1]',
    'nas.local', 'forecast.example.com', '192.168.50.1.example.com', 'localhost.example.com', 'localhost.', '10.0.0.1.nip.io',
  ])('%s is not', (h) => expect(isHomeHost(h)).toBe(false));
});

describe('inspectUrl', () => {
  test.each([
    'http://10.0.0.2:8080', 'http://192.168.50.20:8080/sub', 'http://localhost:8080', 'http://[::1]:8080', 'http://[0:0:0:0:0:0:0:1]',
    'https://forecast.example.com', 'http://forecast.example.com', 'http://203.0.113.5', 'https://nas.local', 'HTTP://192.168.50.20',
  ])('fine: %s', (u) => expect(inspectUrl(u).ok).toBe(true));

  test.each([
    ['a decimal-integer IPv4', 'http://3232248321', 'disguised-host'],
    ['a hex IPv4', 'http://0xC0A83201', 'disguised-host'],
    ['a hex-dotted IPv4', 'https://0xc0.0xa8.1.1', 'disguised-host'],
    ['an octal IPv4', 'http://0300.0250.062.1', 'disguised-host'],
    ['a short IPv4', 'http://192.168.12801', 'disguised-host'],
    ['a short 10/8 IPv4', 'http://10.1', 'disguised-host'],
    ['user info hiding a public host', 'http://192.168.50.1@evil.example.com', 'user-info'],
    ['user info on https', 'https://user:pass@forecast.example.com', 'user-info'],
    ['a backslash trick', 'http://192.168.50.1\\@evil.example.com', 'backslash'],
    ['a relative URL', '/api/v1/whoami', 'not-a-url'],
    ['another scheme', 'ftp://192.168.50.20', 'scheme'],
    ['a websocket', 'ws://192.168.50.20', 'scheme'],
    ['garbage', 'not a url', 'not-a-url'],
  ])('refused: %s', (_, u, problem) => expect(inspectUrl(u)).toEqual({ ok: false, problem }));
});

describe('riskOf: how strong the plain-http warning is', () => {
  test.each(['10.0.0.2', '172.16.5.4', '192.168.50.20', '127.0.0.1', 'localhost', '169.254.10.10', '[::1]', '[fe80::1]', '[fd00::5]'])(
    '%s: home (mild)',
    (h) => expect(riskOf(h)).toBe('home'),
  );
  test.each(['203.0.113.5', 'forecast.example.com', 'nas.local', '100.100.1.1', '192.168.50.1.example.com', '[::ffff:c0a8:3201]', '[2001:db8::1]'])(
    '%s: public (strong)',
    (h) => expect(riskOf(h)).toBe('public'),
  );
});
