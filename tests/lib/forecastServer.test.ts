// CheapHunter Forecast server: pairing payloads, the API client (mocked fetch), roles, offline copy and the
// optional multi-property fields. All addresses and keys are made up.
import { Preferences } from '@capacitor/preferences';
import {
  animalHours, animalOrder, bestWindows, cachedForecast, dayRows, explainError, forecastServer, getProperties, loadForecast,
  loadPairing, logVisit, manualPairing, normalizeForecast, normalizeServerUrl, pair, PairingError, parseLocal, parsePairing, refreshRole,
  resolveRole, selectionQuery, statusMessage, unpair, apiBase, parseServerAddress, dayOnly, resetLaunchStateForTests, getHttpAgreement, probeServer,
  recheckConnection, upgradeToHttpsInBackground, withdrawHttp, insecureWarning, PairingCanceled, DowngradeBlocked, DOWNGRADE_MESSAGE,
  type InsecurePrompt, parseSetupLink, normalizeSetupCode, readPairingInput, readManualInput, isSetupRequired, replaceQuestion, sameServer,
  SETUP_REQUIRED_MESSAGE, SETUP_BAD_CODE, MISTYPED_SCHEME, cachedProperties, isRefused, MAX_SAVED_FORECASTS, serverCacheId, upcomingWindows,
  waitingForCameraNote, pct, sitPct, UNREACHABLE, unreachableBoth,
} from '../../src/lib/forecastServer';
import { getDb } from '../../src/lib/db';
import { HttpError, InsecureRefused } from '../../src/lib/platform/http';

const URL_ = 'https://forecast.example.com';
const ADMIN_TOKEN = 'test-token';
const SHARE_TOKEN = 'chs_test-share-token';
const qr = (o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: ADMIN_TOKEN, role: 'admin', ...o });

// ---------------------------------------------------------------- a fake server

const H = (date: string, hour: number) => `${date}T${String(hour).padStart(2, '0')}:00:00`;
const singleForecast = {
  status: 'ok',
  built_at: '2026-12-20T05:00:00',
  data_as_of: '2026-12-20T04:12:00',
  hours: [{ ts: H('2026-12-20', 6), light: 'dawn', shooting_light: true, temp_f: 31 }],
  notes: ["Forecast only. Shooting hours shown are approximate (sunrise-30 min to sunset+30 min): check your state's regulations."],
  animals: {
    doe: { name: 'Doe', n_visits: 40, usual: 0.05, windows: [{ start: H('2026-12-21', 16), end: H('2026-12-21', 18), p: 0.2 }], hours: [] },
    deer_all: {
      name: 'Any deer',
      n_visits: 90,
      usual: 0.08,
      windows: [
        { start: H('2026-12-20', 6), end: H('2026-12-20', 8), p: 0.31 },
        { start: H('2026-12-21', 16), end: H('2026-12-21', 18), p: 0.42 },
      ],
      hours: [
        { ts: H('2026-12-20', 6), p: 0.1, heat: 'warm' },
        { ts: H('2026-12-20', 7), p: 0.2, heat: 'hot' },
        { ts: H('2026-12-21', 6), p: 0.05, heat: 'usual' },
      ],
    },
  },
  fit_hours: 1000,
};
const multiForecast = {
  ...singleForecast,
  animals: {
    deer_all: {
      name: 'Any deer',
      windows: [
        { start: H('2026-12-20', 6), end: H('2026-12-20', 8), p: 0.31, property_id: 1, property: 'North tract' },
        { start: H('2026-12-20', 16), end: H('2026-12-20', 18), p: 0.5, property_id: 2, property: 'South tract' },
      ],
      hours: [{ ts: H('2026-12-20', 6), p: 0.1 }],
    },
  },
  selection: { all: true, cameras: ['cam-a', 'cam-b'], properties: [1, 2] },
  properties: [
    {
      property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }], notes: [], hours: [],
      animals: { deer_all: { hours: [{ ts: H('2026-12-20', 6), p: 0.1 }], windows: [{ start: H('2026-12-20', 6), end: H('2026-12-20', 8), p: 0.31, property_id: 1, property: 'North tract' }] } },
    },
    {
      property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-b', name: 'Trail' }], notes: [], hours: [],
      animals: { deer_all: { hours: [{ ts: H('2026-12-20', 16), p: 0.3 }], windows: [{ start: H('2026-12-20', 16), end: H('2026-12-20', 18), p: 0.5, property_id: 2, property: 'South tract' }] } },
    },
  ],
};

type Call = { url: string; method: string; headers: Record<string, string>; body?: any };
let calls: Call[];
let offline: boolean;
/** Schemes the fake server doesn't answer on (connection refused). */
let down: Set<string>;
let routes: Record<string, (c: Call) => { status: number; body?: any }>;

const json = (status: number, body?: any) => ({
  ok: status < 400,
  status,
  json: async () => {
    if (body === undefined) throw new Error('no body');
    return body;
  },
});

function defaultRoutes(): typeof routes {
  const auth = (c: Call) => c.headers.Authorization?.replace(/^Bearer /, '');
  return {
    'GET /api/v1/health': () => ({ status: 200, body: { ok: true, version: '0.1.0', api_version: 1 } }),
    'GET /api/v1/whoami': (c) =>
      auth(c) === ADMIN_TOKEN
        ? { status: 200, body: { role: 'admin' } }
        : auth(c) === SHARE_TOKEN
          ? { status: 200, body: { role: 'share', key_id: 3, label: 'Hunting buddy', scopes: ['forecast'], properties: null, cameras: ['cam-a'] } }
          : { status: 401, body: { detail: 'missing or wrong API token' } },
    'GET /api/v1/forecast': () => ({ status: 200, body: singleForecast }),
    'GET /api/v1/properties': () => ({ status: 404, body: { detail: 'Not Found' } }),
    'POST /api/v1/refills': (c) => (auth(c) === ADMIN_TOKEN ? { status: 201, body: { refill_id: 1, ...c.body } } : { status: 403, body: { detail: "this is a read-only share key: it can't do that" } }),
  };
}

beforeEach(async () => {
  calls = [];
  offline = false;
  down = new Set();
  routes = defaultRoutes();
  resetLaunchStateForTests();
  forecastServer.blocked = null;
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.notice = null;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const c: Call = { url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(c);
    if (offline) throw new TypeError('Failed to fetch');
    const u = new URL(url);
    if (down.has(u.protocol)) throw new TypeError('Failed to fetch');
    const r = routes[`${c.method} ${u.pathname}`];
    if (!r) return json(404, { detail: 'Not Found' });
    const { status, body } = r(c);
    return json(status, body);
  });
});

// ---------------------------------------------------------------- payload parsing

describe('parsePairing', () => {
  test('reads the QR JSON', () => {
    expect(parsePairing(qr())).toEqual({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: ADMIN_TOKEN, role: 'admin', explicit: 'https' });
  });

  test('keeps a share role and fp; tidies the url', () => {
    const p = parsePairing(qr({ url: `${URL_}/`, role: 'share', token: SHARE_TOKEN, fp: 'AB:CD' }));
    expect(p).toMatchObject({ url: URL_, role: 'share', token: SHARE_TOKEN, fp: 'AB:CD' });
  });

  test('role is optional', () => {
    expect(parsePairing(qr({ role: undefined })).role).toBeUndefined();
  });

  test('surrounding whitespace is fine', () => {
    expect(parsePairing(`\n  ${qr()}  \n`).url).toBe(URL_);
  });

  test.each([
    ['wrong kind', qr({ kind: 'something-else' }), /isn't a CheapHunter Forecast/],
    ['newer version', qr({ v: 2 }), /newer server/],
    ['no version', qr({ v: undefined }), /newer server/],
    ['unknown role', qr({ role: 'owner' }), /Unknown key type/],
    ['missing token', qr({ token: '' }), /key/],
    ['token with spaces', qr({ token: 'a b' }), /doesn't look right/],
    ['missing url', qr({ url: '' }), /address/],
    ['broken JSON', '{"v":1,"kind":', /valid pairing data/],
    ['random text', 'hello there you', /isn't a CheapHunter Forecast/],
    ['empty', '   ', /Nothing to read/],
    ['a disguised IP', qr({ url: 'http://0xC0A83201:8080' }), /normal IP address/],
    ['another scheme', qr({ url: 'ftp://forecast.example.com' }), /https:\/\/ or http:\/\//],
  ])('rejects %s', (_, text, msg) => {
    expect(() => parsePairing(text)).toThrow(PairingError);
    expect(() => parsePairing(text)).toThrow(msg);
  });

  test('accepts "address key" pasted on one or two lines, with or without a scheme', () => {
    expect(parsePairing(`${URL_} ${ADMIN_TOKEN}`)).toEqual({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: ADMIN_TOKEN, explicit: 'https' });
    expect(parsePairing(`${URL_}\n${SHARE_TOKEN}`).token).toBe(SHARE_TOKEN);
    expect(parsePairing(`forecast.example.com:8443 ${ADMIN_TOKEN}`)).toEqual({ v: 1, kind: 'cheaphunter-forecast', url: 'https://forecast.example.com:8443', token: ADMIN_TOKEN });
  });

  test('http addresses are accepted from a QR, a paste or by hand (the connection is decided when pairing)', () => {
    expect(parsePairing(qr({ url: 'http://192.168.50.20:8080' }))).toMatchObject({ url: 'http://192.168.50.20:8080', explicit: 'http' });
    expect(parsePairing(`http://forecast.example.com ${ADMIN_TOKEN}`).url).toBe('http://forecast.example.com');
    expect(manualPairing('http://100.64.0.1:8080', ADMIN_TOKEN).url).toBe('http://100.64.0.1:8080');
  });
});

describe('server addresses', () => {
  test('tidied: lower-case scheme and host, no trailing slash, path kept', () => {
    expect(normalizeServerUrl(' https://forecast.example.com:8443/sub/ ')).toBe('https://forecast.example.com:8443/sub');
    expect(normalizeServerUrl('HTTPS://Forecast.Example.com')).toBe(URL_);
    expect(normalizeServerUrl('http://192.168.50.20:8080/')).toBe('http://192.168.50.20:8080');
    expect(normalizeServerUrl('http://[0:0:0:0:0:0:0:1]:8080')).toBe('http://[::1]:8080');
  });

  test('which scheme was written: none (tried as https first), https (never falls back) or http', () => {
    expect(parseServerAddress('forecast.example.com')).toEqual({ url: URL_ });
    expect(parseServerAddress('192.168.50.20:8080')).toEqual({ url: 'https://192.168.50.20:8080' });
    expect(parseServerAddress('https://forecast.example.com')).toEqual({ url: URL_, explicit: 'https' });
    expect(parseServerAddress('http://192.168.50.20:8080')).toEqual({ url: 'http://192.168.50.20:8080', explicit: 'http' });
  });

  test.each([
    ['http://3232248321', /normal IP/],
    ['http://0xC0A83201', /normal IP/],
    ['0300.0250.062.1', /normal IP/],
    ['http://192.168.12801', /normal IP/],
    ['http:forecast.example.com', /mistyped/],
    ['http//forecast.example.com', /mistyped/],
    ['https//forecast.example.com', /mistyped/],
    ['https:/forecast.example.com', /mistyped/],
    ['ftp://forecast.example.com', /https:\/\/ or http:\/\//],
    ['javascript:alert(1)', /https:\/\/ or http:\/\//],
    ['ws://192.168.50.20', /https:\/\/ or http:\/\//],
    ['http://192.168.50.1\\@evil.example.com', /user name|web address/],
  ])('refuses %s', (url, msg) => {
    expect(() => normalizeServerUrl(url)).toThrow(msg);
  });

  test('apiBase refuses disguised addresses', () => {
    expect(apiBase(URL_)).toBe(`${URL_}/api/v1`);
    expect(apiBase('http://192.168.50.20:8080')).toBe('http://192.168.50.20:8080/api/v1');
    expect(() => apiBase('http://0xC0A83201')).toThrow();
    expect(() => apiBase('/forecast-dev')).toThrow();
  });

  test('user name and password are refused, including the user@host trick', () => {
    expect(() => normalizeServerUrl('https://user:pass@forecast.example.com')).toThrow(/user name/);
    expect(() => normalizeServerUrl('http://192.168.50.1@evil.example.com')).toThrow(/user name/);
    expect(() => normalizeServerUrl('192.168.50.1@evil.example.com')).toThrow(/user name/);
  });

  test('manualPairing checks both fields', () => {
    expect(manualPairing(URL_, ` ${ADMIN_TOKEN} `)).toMatchObject({ url: URL_, token: ADMIN_TOKEN });
    expect(() => manualPairing('', ADMIN_TOKEN)).toThrow(/address/);
    expect(() => manualPairing(URL_, '')).toThrow(/key/);
  });
});

// ---------------------------------------------------------------- roles

describe('roles', () => {
  test('the server decides; the QR role is only a fallback; neither means read-only', () => {
    expect(resolveRole({ role: 'share' }, 'admin')).toBe('share');
    expect(resolveRole({ role: 'admin' }, 'share')).toBe('admin');
    expect(resolveRole({ role: 'weird' as any }, 'admin')).toBe('admin');
    expect(resolveRole(null, 'admin')).toBe('admin');
    expect(resolveRole(undefined)).toBe('share');
  });

  test('pairing an admin QR: health, then whoami with the Bearer key, then saved', async () => {
    const { pairing, warnings } = await pair(parsePairing(qr()));
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(['GET /api/v1/health', 'GET /api/v1/whoami']);
    expect(calls[0].headers.Authorization).toBeUndefined(); // health needs no key
    expect(calls[1].headers.Authorization).toBe(`Bearer ${ADMIN_TOKEN}`);
    expect(pairing).toMatchObject({ url: URL_, token: ADMIN_TOKEN, role: 'admin' });
    expect(warnings).toEqual([]);
    forecastServer.loaded = false;
    forecastServer.pairing = null;
    expect(await loadPairing()).toMatchObject({ url: URL_, role: 'admin' }); // survives a restart
  });

  test('a QR that claims admin but holds a share key is a share key', async () => {
    const { pairing, warnings } = await pair(parsePairing(qr({ token: SHARE_TOKEN, role: 'admin' })));
    expect(pairing).toMatchObject({ role: 'share', label: 'Hunting buddy', scopes: ['forecast'], properties: null, cameras: ['cam-a'] });
    expect(warnings.join(' ')).toMatch(/server says/);
  });

  test('a key typed by hand gets its role from whoami', async () => {
    const { pairing } = await pair(manualPairing(URL_, SHARE_TOKEN));
    expect(pairing.role).toBe('share');
  });

  test('a wrong key is refused and nothing is saved', async () => {
    await expect(pair(manualPairing(URL_, 'not-the-key'))).rejects.toMatchObject({ status: 401 });
    expect(forecastServer.pairing).toBeNull();
    expect((await Preferences.get({ key: 'cheaphunter-forecast-server' })).value).toBeNull();
  });

  test('an address that is not a forecast server is refused before the key is sent', async () => {
    routes['GET /api/v1/health'] = () => ({ status: 200, body: { hello: 'world' } });
    await expect(pair(parsePairing(qr()))).rejects.toThrow(/isn't a CheapHunter Forecast server/);
    expect(calls).toHaveLength(1);
  });

  test('a certificate fingerprint is ignored with a warning', async () => {
    const { warnings } = await pair(parsePairing(qr({ fp: 'AB:CD' })));
    expect(warnings.join(' ')).toMatch(/real \(free\) certificate/);
  });

  test('refreshRole follows the server when a key changes', async () => {
    await pair(parsePairing(qr()));
    routes['GET /api/v1/whoami'] = () => ({ status: 200, body: { role: 'share', scopes: ['forecast'], cameras: null } });
    expect((await refreshRole()).role).toBe('share');
    expect(forecastServer.pairing?.role).toBe('share');
  });

  test('unpair forgets the server and the saved forecast', async () => {
    await pair(parsePairing(qr()));
    await loadForecast();
    expect(await cachedForecast()).not.toBeNull();
    await unpair();
    expect(forecastServer.pairing).toBeNull();
    expect(await cachedForecast()).toBeNull();
    await expect(loadForecast()).rejects.toThrow(/No forecast server/);
  });

  test('pairing another server drops the old server\'s saved forecast', async () => {
    await pair(parsePairing(qr()));
    await loadForecast();
    await pair(manualPairing('https://other.example.com', ADMIN_TOKEN));
    expect(await cachedForecast()).toBeNull();
  });
});

// ---------------------------------------------------------------- API client

describe('API client', () => {
  beforeEach(async () => {
    await pair(parsePairing(qr()));
    calls = [];
  });

  test('forecast: GET with the key, default selection', async () => {
    const r = await loadForecast();
    expect(calls[0].url).toBe(`${URL_}/api/v1/forecast`);
    expect(calls[0].headers.Authorization).toBe(`Bearer ${ADMIN_TOKEN}`);
    expect(r.stale).toBe(false);
    expect(Object.keys(r.forecast.animals)).toEqual(['doe', 'deer_all']);
  });

  test('selection query', () => {
    expect(selectionQuery()).toBe('');
    expect(selectionQuery({ properties: [] })).toBe('');
    expect(selectionQuery({ properties: [1, 2] })).toBe('?properties=1%2C2');
    expect(selectionQuery({ cameras: ['cam-a', 'cam-b'], properties: [2] })).toBe('?properties=2&cameras=cam-a%2Ccam-b');
  });

  test('a selection is sent to the server', async () => {
    await loadForecast({ properties: [2] });
    expect(calls[0].url).toBe(`${URL_}/api/v1/forecast?properties=2`);
  });

  test('offline: the last good forecast comes back marked stale', async () => {
    await loadForecast();
    offline = true;
    const r = await loadForecast();
    expect(r.stale).toBe(true);
    expect(r.error).toMatch(/Couldn't reach the server/);
    expect(r.forecast.animals.deer_all.name).toBe('Any deer');
  });

  test('server errors fall back to the saved copy too', async () => {
    await loadForecast();
    routes['GET /api/v1/forecast'] = () => ({ status: 502 });
    expect((await loadForecast()).stale).toBe(true);
  });

  test('offline with nothing saved throws', async () => {
    offline = true;
    await expect(loadForecast()).rejects.toThrow();
  });

  test('a revoked key does not fall back to old data', async () => {
    await loadForecast();
    routes['GET /api/v1/forecast'] = () => ({ status: 401, body: { detail: 'missing or wrong API token' } });
    const e = await loadForecast().catch((x) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect(explainError(e)).toMatch(/pair again/);
  });

  test('each selection has its own saved copy', async () => {
    await loadForecast();
    expect(await cachedForecast({ properties: [2] })).toBeNull();
  });

  test('log a visit: POST /refills with the property when one is chosen', async () => {
    await logVisit('2026-12-20T07:30:00', 'filled feeder', 2);
    expect(calls[0]).toMatchObject({ method: 'POST', url: `${URL_}/api/v1/refills`, body: { ts: '2026-12-20T07:30:00', note: 'filled feeder', property_id: 2 } });
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    calls = [];
    await logVisit('2026-12-20T07:30:00');
    expect(calls[0].body).toEqual({ ts: '2026-12-20T07:30:00', note: '' });
  });

  test('I was at a camera (A11): the camera and what was done, with the camera\'s property for older servers', async () => {
    await logVisit('2026-12-20T07:30:00', '', 2, { camera: 'cam-c', kind: 'card' });
    expect(calls[0].body).toEqual({ ts: '2026-12-20T07:30:00', note: '', property_id: 2, camera: 'cam-c', kind: 'card' });
    calls = [];
    await logVisit('2026-12-20T07:30:00', 'n', 1, { kind: '' });     // not said: left out, as an older app sent it
    expect(calls[0].body).toEqual({ ts: '2026-12-20T07:30:00', note: 'n', property_id: 1 });
  });

  test('a share key cannot log a visit (the server refuses)', async () => {
    await pair(manualPairing(URL_, SHARE_TOKEN));
    const e = await logVisit('2026-12-20T07:30:00').catch((x) => x);
    expect(e).toMatchObject({ status: 403 });
    expect(explainError(e)).toMatch(/read-only share key/);
  });

  test('share key names are trimmed and a blank or spaces-only name is stopped before sending (the server refuses it too)', async () => {
    const { shareKeyBody, PairingError: PE } = await import('../../src/lib/forecastServer');
    expect(shareKeyBody({ label: '  Hunting buddy  ', scopes: ['forecast'], properties: null, cameras: null }).label).toBe('Hunting buddy');
    for (const label of ['', '   ', '\t\n'])
      expect(() => shareKeyBody({ label, scopes: ['forecast'], properties: null, cameras: null })).toThrow(PE);
  });

  test('a 422 reads plainly: a blank name is "The name can\'t be empty.", with no HTTP code', () => {
    expect(explainError(new HttpError(422, "label: can't be empty"))).toBe("The name can't be empty.");
    expect(explainError(new HttpError(422, "name: can't be empty"))).toBe("The name can't be empty.");
    expect(explainError(new HttpError(422, "label: is too long; scopes: is missing"))).toBe('The name is too long. scopes: is missing.');
    expect(explainError(new HttpError(422, 'photos are turned on only after you accept the note.'))).toBe('photos are turned on only after you accept the note.');
    expect(explainError(new HttpError(422))).toBe('The server said HTTP 422.');
  });

  test('a 4xx with the server\'s own words (an expired pairing code) shows just those words, no "(HTTP 400)"', () => {
    const code = "That pairing code didn't work: it's used already, ran out (codes last 10 minutes) or was mistyped. Make a new one under Connect your phone.";
    expect(explainError(new HttpError(400, code))).toBe(code);
    expect(explainError(new HttpError(400, '  No such camera  '))).toBe('No such camera.');
    expect(explainError(new HttpError(409, 'Already done!'))).toBe('Already done!');
    expect(explainError(new HttpError(400, ''))).toBe('The server said HTTP 400.');
    expect(explainError(new HttpError(429))).toBe('The server said HTTP 429.');
    expect(explainError(new HttpError(502))).toMatch(/problem \(HTTP 502\)/);
  });

  test('explainError', () => {
    // a self-signed server (Android's own words), never shown raw
    for (const m of [
      'java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.',
      'javax.net.ssl.SSLPeerUnverifiedException: Hostname 127.0.0.1 not verified',
      'net::ERR_CERT_AUTHORITY_INVALID',
    ])
      expect(explainError(new Error(m))).toMatch(/certificate isn't one this device trusts/);
    expect(explainError(new HttpError(500))).toMatch(/problem/);
    expect(explainError(new HttpError(404, "no forecast for 'elk'"))).toBe("no forecast for 'elk'");
    expect(explainError(new TypeError('Failed to fetch'))).toMatch(/Couldn't reach/);
    // other runtimes' words for no answer at all: Firefox, Safari, Node's undici
    for (const m of ['NetworkError when attempting to fetch resource.', 'Load failed', 'fetch failed'])
      expect(explainError(new TypeError(m))).toBe(UNREACHABLE);
  });
});

// ---------------------------------------------------------------- optional multi-property fields

describe('properties (newer servers)', () => {
  beforeEach(async () => {
    await pair(parsePairing(qr()));
  });

  test('/properties missing (404): null, so the picker stays hidden', async () => {
    expect(await getProperties()).toBeNull();
  });

  test('/properties present: listed', async () => {
    routes['GET /api/v1/properties'] = () => ({
      status: 200,
      body: [
        { property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }], default: true, note: '', lat: null, lon: null },
        { property_id: 2, name: 'South tract', cameras: [] },
        { name: 'broken' },
      ],
    });
    expect((await getProperties())!.map((p) => p.name)).toEqual(['North tract', 'South tract']);
  });

  test('other /properties errors are real errors', async () => {
    routes['GET /api/v1/properties'] = () => ({ status: 500 });
    await expect(getProperties()).rejects.toBeInstanceOf(HttpError);
  });

  test('old single-location shape: no properties or selection, everything still works', () => {
    const fc = normalizeForecast(singleForecast);
    expect(fc.properties).toBeUndefined();
    expect(fc.selection).toBeUndefined();
    expect(bestWindows(fc, 'deer_all').map((w) => w.p)).toEqual([0.42, 0.31]);
    expect(bestWindows(fc, 'deer_all', 1).map((w) => w.p)).toEqual([0.42, 0.31]); // windows without property_id count for any
    expect(animalHours(fc, 'deer_all', 1)).toHaveLength(3);
  });

  test('new shape: windows name their property; per-property blocks are used when one is picked', () => {
    const fc = normalizeForecast(multiForecast);
    expect(fc.selection).toEqual({ all: true, cameras: ['cam-a', 'cam-b'], properties: [1, 2] });
    expect(bestWindows(fc, 'deer_all').map((w) => w.property)).toEqual(['South tract', 'North tract']);
    expect(bestWindows(fc, 'deer_all', 1).map((w) => w.property)).toEqual(['North tract']);
    expect(animalHours(fc, 'deer_all', 2)).toEqual([{ ts: H('2026-12-20', 16), p: 0.3 }]);
    expect(animalHours(fc, 'deer_all')).toEqual([{ ts: H('2026-12-20', 6), p: 0.1 }]); // top level = first property
  });

  test('a picked property with no per-property block falls back to filtering the windows', () => {
    const fc = normalizeForecast({ ...multiForecast, properties: undefined });
    expect(bestWindows(fc, 'deer_all', 2).map((w) => w.property)).toEqual(['South tract']);
  });

  test('building before the first forecast', () => {
    const fc = normalizeForecast({ status: 'building', animals: {}, hours: [], properties: [] });
    expect(animalOrder(fc)).toEqual([]);
    expect(fc.properties).toEqual([]);
    expect(statusMessage(fc.status)).toMatch(/building/);
  });

  test('odd or missing fields do not break the screen', () => {
    const fc = normalizeForecast({ animals: { x: { windows: [{ start: 'a' }, null] }, y: null }, hours: 'nope', properties: 'nope', selection: 3, notes: 'n' });
    expect(fc.animals).toEqual({ x: { name: 'x', windows: [] } });
    expect(fc.hours).toEqual([]);
    expect(fc.properties).toBeUndefined();
    expect(fc.selection).toBeUndefined();
    expect(fc.notes).toBeUndefined();
    expect(() => normalizeForecast(null)).toThrow();
  });
});

// ---------------------------------------------------------------- display helpers

describe('display helpers', () => {
  test('camera photo times show the day only, never a time of day', () => {
    const now = new Date(2026, 11, 20, 15, 0);
    expect(dayOnly('2026-12-20T14:57:12', now)).toBe('Today');
    expect(dayOnly('2026-12-20T00:00:01', now)).toBe('Today');
    expect(dayOnly('2026-12-19T23:59:00', now)).toBe('Yesterday');
    const older = dayOnly('2026-12-02T06:41:00', now);
    expect(older).toMatch(/2/);
    expect(older).not.toMatch(/6:41|06:41|AM|PM|:/);
    expect(dayOnly('2025-11-02T06:41:00', now)).toMatch(/2025/);
    expect(dayOnly(null, now)).toBe('—');
    expect(dayOnly('garbage', now)).toBe('—');
  });

  test('animals: deer groups first, then the server\'s order', () => {
    const fc = normalizeForecast({ animals: { turkey: { name: 'Turkey', windows: [] }, doe: { name: 'Doe', windows: [] }, deer_all: { name: 'Any deer', windows: [] } }, hours: [] });
    expect(animalOrder(fc)).toEqual(['deer_all', 'doe', 'turkey']);
  });

  test('server times are read as wall-clock times', () => {
    const d = parseLocal('2026-12-20T06:30:00');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 20, 6, 30]);
    expect(parseLocal('2026-12-20').getHours()).toBe(0);
    expect(Number.isNaN(parseLocal('garbage').getTime())).toBe(true);
  });

  test('dayRows groups hours by day, keeps the best, stops at the day limit', () => {
    const rows = dayRows(singleForecast.animals.deer_all.hours as any);
    expect(rows.map((r) => r.date)).toEqual(['2026-12-20', '2026-12-21']);
    expect(rows[0]).toMatchObject({ best: 0.2, hours: [{ hour: 6, p: 0.1, heat: 'warm' }, { hour: 7, p: 0.2, heat: 'hot' }] });
    expect(dayRows(singleForecast.animals.deer_all.hours as any, 1)).toHaveLength(1);
    expect(dayRows(undefined)).toEqual([]);
  });
});

// ---------------------------------------------------------------- connections: https first, http only if agreed

const HOME = 'http://192.168.50.20:8080';
const keyed = () => calls.filter((c) => c.headers.Authorization);
const overHttp = () => keyed().filter((c) => c.url.startsWith('http:'));
const restart = async () => {
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  await loadPairing();
};

describe('pairing: https first, plain http only with agreement', () => {
  test('https works: used and saved, no question asked', async () => {
    const ask = vi.fn(async () => true);
    const { pairing } = await pair(manualPairing('forecast.example.com', ADMIN_TOKEN), { confirmInsecure: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(pairing.url).toBe(URL_);
    expect(pairing.insecure).toBeUndefined();
    expect(overHttp()).toHaveLength(0);
  });

  test('an http:// address is still tried over https first, and https is used if it answers', async () => {
    const ask = vi.fn(async () => true);
    const { pairing } = await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(pairing.url).toBe('https://192.168.50.20:8080');
  });

  test('https down, http up: asks; saying no sends nothing with the key and pairs nothing', async () => {
    down.add('https:');
    const ask = vi.fn(async () => false);
    await expect(pair(manualPairing('192.168.50.20:8080', ADMIN_TOKEN), { confirmInsecure: ask })).rejects.toBeInstanceOf(PairingCanceled);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(keyed()).toHaveLength(0);
    expect(calls.map((c) => c.url)).toEqual(['https://192.168.50.20:8080/api/v1/health', 'http://192.168.50.20:8080/api/v1/health']);
    expect(forecastServer.pairing).toBeNull();
    expect(await getHttpAgreement(HOME)).toBeNull();
  });

  test('with no way to ask, http is never used', async () => {
    down.add('https:');
    await expect(pair(manualPairing(HOME, ADMIN_TOKEN))).rejects.toBeInstanceOf(PairingCanceled);
    expect(keyed()).toHaveLength(0);
  });

  test('saying yes pairs over http; the key is sent only after the answer', async () => {
    down.add('https:');
    let callsWhenAsked = -1;
    const ask = vi.fn(async (p: InsecurePrompt) => {
      callsWhenAsked = calls.length;
      expect(p).toMatchObject({ origin: HOME, host: '192.168.50.20:8080', level: 'home' });
      return true;
    });
    const { pairing } = await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask });
    expect(calls.slice(0, callsWhenAsked).some((c) => c.headers.Authorization)).toBe(false);
    expect(keyed()[0].url).toBe(`${HOME}/api/v1/whoami`);
    expect(pairing).toMatchObject({ url: HOME, role: 'admin', insecure: { level: 'home' } });
    expect(await getHttpAgreement(HOME)).toMatchObject({ origin: HOME, level: 'home', agreedAt: expect.any(Number) });
  });

  test('an explicit https:// address never falls back to http', async () => {
    down.add('https:');
    const ask = vi.fn(async () => true);
    await expect(pair(manualPairing('https://192.168.50.20:8080', ADMIN_TOKEN), { confirmInsecure: ask })).rejects.toThrow();
    expect(ask).not.toHaveBeenCalled();
    expect(calls.every((c) => c.url.startsWith('https:'))).toBe(true);
    // the QR's https address counts as explicit too
    await expect(pair(parsePairing(qr()), { confirmInsecure: ask })).rejects.toThrow();
    expect(ask).not.toHaveBeenCalled();
  });

  test('https answering, but not as a forecast server: an error, no fallback', async () => {
    routes['GET /api/v1/health'] = (c) => (c.url.startsWith('https:') ? { status: 404 } : { status: 200, body: { ok: true, api_version: 1 } });
    const ask = vi.fn(async () => true);
    await expect(pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask })).rejects.toBeInstanceOf(HttpError);
    expect(ask).not.toHaveBeenCalled();
  });

  test('http answering, but not as a forecast server: no question', async () => {
    down.add('https:');
    routes['GET /api/v1/health'] = () => ({ status: 200, body: { hello: 'world' } });
    const ask = vi.fn(async () => true);
    await expect(pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask })).rejects.toThrow(/isn't a CheapHunter Forecast server/);
    expect(ask).not.toHaveBeenCalled();
  });

  test('neither answers the same way (no signal, wrong address): one plain sentence, not the reason twice', async () => {
    down.add('https:').add('http:');
    const err = await probeServer(HOME).catch((e) => e);
    expect(err.message).toBe(UNREACHABLE);
  });

  test('neither answers, for different reasons: both named once each', () => {
    expect(unreachableBoth(UNREACHABLE, UNREACHABLE)).toBe(UNREACHABLE);
    const two = unreachableBoth("The server didn't answer in time.", UNREACHABLE);
    expect(two).toMatch(/^Couldn't reach the server\. Over https: The server didn't answer in time\. Over plain http: Couldn't reach/);
    expect(two).not.toMatch(/\(\(|\)\)/);
  });

  test.each([
    ['192.168.50.20:8080', 'home'],
    ['10.0.0.2', 'home'],
    ['localhost:8080', 'home'],
    ['[fd00::1]:8080', 'home'],
    ['forecast.example.com', 'public'],
    ['203.0.113.5:8080', 'public'],
    ['nas.local:8080', 'public'],
    ['100.64.0.1:8080', 'public'],
  ])('the warning for %s is %s', async (addr, level) => {
    down.add('https:');
    const ask = vi.fn(async (_p: InsecurePrompt) => false);
    await pair(manualPairing(addr, ADMIN_TOKEN), { confirmInsecure: ask }).catch(() => {});
    expect(ask.mock.calls[0][0].level).toBe(level);
  });

  test('warning text: mild at home, strong and two steps anywhere else', () => {
    const home = insecureWarning({ origin: HOME, host: '192.168.50.20:8080', level: 'home', httpsError: '' });
    expect(home.steps).toBe(1);
    expect(home.message).toMatch(/usually fine on your home network/);
    const pub = insecureWarning({ origin: 'http://forecast.example.com', host: 'forecast.example.com', level: 'public', httpsError: '' });
    expect(pub.steps).toBe(2);
    expect(pub.message).toMatch(/anyone between you and the server/);
    expect(pub.message).toMatch(/access key/);
    expect(pub.message).toMatch(/reverse-proxy/);
  });

  test('the agreement covers one origin: another port or host asks again', async () => {
    down.add('https:');
    const ask = vi.fn(async () => true);
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask });
    await pair(manualPairing('http://192.168.50.20:8081', ADMIN_TOKEN), { confirmInsecure: ask });
    await pair(manualPairing('http://192.168.50.21:8081', ADMIN_TOKEN), { confirmInsecure: ask });
    expect(ask).toHaveBeenCalledTimes(3);
    // only the current origin's agreement is kept
    expect(await getHttpAgreement(HOME)).toBeNull();
    expect(await getHttpAgreement('http://192.168.50.20:8081')).toBeNull();
    expect(await getHttpAgreement('http://192.168.50.21:8081')).not.toBeNull();
  });

  test('pairing the same server again asks again', async () => {
    down.add('https:');
    const ask = vi.fn(async () => true);
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask });
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  test('a refused re-pair keeps the current http pairing working', async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    await expect(pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => false })).rejects.toBeInstanceOf(PairingCanceled);
    expect((await loadForecast()).stale).toBe(false);
  });
});

describe('an agreed http server keeps working silently (the home-server case)', () => {
  test('many connections, restarts, outages and role checks: never asked again, never blocked', async () => {
    down.add('https:');
    const ask = vi.fn(async () => true);
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: ask });
    expect(ask).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i++) {
      expect((await loadForecast()).stale).toBe(false);
      await refreshRole();
      void upgradeToHttpsInBackground();
      if (i % 3 === 0) await restart();
      if (i % 4 === 1) {
        down.add('http:'); // the server is off for a while
        const r = await loadForecast();
        expect(r.stale).toBe(true);
        expect(r.error).toMatch(/Couldn't reach the server/);
        down.delete('http:');
      }
      await recheckConnection({ confirmInsecure: ask }); // even the re-check button doesn't ask
    }
    expect(ask).toHaveBeenCalledTimes(1);
    expect(forecastServer.blocked).toBeNull();
    expect(forecastServer.pairing?.url).toBe(HOME);
    expect(await getHttpAgreement(HOME)).not.toBeNull();
  });

  test('the https check runs at most once per launch', async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    calls = [];
    await Promise.all([upgradeToHttpsInBackground(), upgradeToHttpsInBackground()]);
    await upgradeToHttpsInBackground();
    await loadForecast();
    expect(calls.filter((c) => c.url.startsWith('https:'))).toHaveLength(1);
    await restart();
    calls = [];
    await upgradeToHttpsInBackground();
    expect(calls.filter((c) => c.url.startsWith('https:'))).toHaveLength(1);
  });

  test("requests don't wait for the https check", async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    // https now hangs (a firewall dropping packets): the check is still out when the forecast arrives
    const real = (globalThis as any).fetch;
    (globalThis as any).fetch = vi.fn((url: string, init: any) => (url.startsWith('https:') ? new Promise(() => {}) : real(url, init)));
    let settled = false;
    void upgradeToHttpsInBackground().finally(() => (settled = true));
    const r = await loadForecast();
    expect(r.stale).toBe(false);
    expect(settled).toBe(false);
  });

  test('https answering as the same server (accepts the key there): quiet upgrade, http agreement cleared', async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    down.delete('https:');
    calls = [];
    expect(await upgradeToHttpsInBackground()).toBe(true);
    expect(forecastServer.pairing).toMatchObject({ url: 'https://192.168.50.20:8080' });
    expect(forecastServer.pairing?.insecure).toBeUndefined();
    expect(await getHttpAgreement(HOME)).toBeNull();
    expect(overHttp()).toHaveLength(0);
    await restart();
    expect(forecastServer.pairing?.url).toBe('https://192.168.50.20:8080');
  });

  test("https answering but refusing the key (not the same server): no upgrade", async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    down.delete('https:');
    const who = routes['GET /api/v1/whoami'];
    routes['GET /api/v1/whoami'] = (c) => (c.url.startsWith('https:') ? { status: 401 } : who(c));
    expect(await upgradeToHttpsInBackground()).toBe(false);
    expect(forecastServer.pairing?.url).toBe(HOME);
    expect(await getHttpAgreement(HOME)).not.toBeNull();
  });

  test('withdrawing the agreement: https if the server has it, else unpaired', async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    expect(await withdrawHttp()).toBe('unpaired');
    expect(forecastServer.pairing).toBeNull();
    expect(await getHttpAgreement(HOME)).toBeNull();
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    down.delete('https:');
    expect(await withdrawHttp()).toBe('https');
    expect(forecastServer.pairing?.url).toBe('https://192.168.50.20:8080');
  });
});

describe('a server that has worked over https never falls back to http', () => {
  test('https down, http up: blocked with a clear message; no key over http; no way to agree', async () => {
    const { pairing } = await pair(manualPairing('forecast.example.com', ADMIN_TOKEN));
    expect(pairing.url).toBe(URL_);
    await loadForecast(); // a saved copy
    down.add('https:');
    calls = [];
    const r = await loadForecast();
    expect(r.stale).toBe(true);
    expect(r.cause).toBeInstanceOf(DowngradeBlocked);
    expect(forecastServer.blocked).toBe(DOWNGRADE_MESSAGE);
    expect(DOWNGRADE_MESSAGE).toMatch(/used to work over a secure \(https\) connection/);
    // http was asked without the key, only to see if it answers
    expect(calls.some((c) => c.url === 'http://forecast.example.com/api/v1/health' && !c.headers.Authorization)).toBe(true);
    const ask = vi.fn(async () => true);
    await expect(recheckConnection({ confirmInsecure: ask })).rejects.toBeInstanceOf(DowngradeBlocked);
    await expect(logVisit('2026-12-20T07:00:00')).rejects.toBeInstanceOf(DowngradeBlocked);
    await expect(refreshRole()).rejects.toBeInstanceOf(DowngradeBlocked);
    expect(ask).not.toHaveBeenCalled();
    expect(overHttp()).toHaveLength(0);
    expect(forecastServer.pairing?.url).toBe(URL_);
    expect(await getHttpAgreement('http://forecast.example.com')).toBeNull();
  });

  test('https back: the block clears by itself', async () => {
    await pair(manualPairing('forecast.example.com', ADMIN_TOKEN));
    await loadForecast();
    down.add('https:');
    await loadForecast();
    expect(forecastServer.blocked).not.toBeNull();
    down.delete('https:');
    const r = await loadForecast();
    expect(r.stale).toBe(false);
    expect(forecastServer.blocked).toBeNull();
  });

  test('both down: just offline, no alarm', async () => {
    await pair(manualPairing('forecast.example.com', ADMIN_TOKEN));
    await loadForecast();
    down.add('https:').add('http:');
    const r = await loadForecast();
    expect(r.stale).toBe(true);
    expect(r.cause).not.toBeInstanceOf(DowngradeBlocked);
    expect(forecastServer.blocked).toBeNull();
  });

  test('pairing again (or another address) goes through normal setup, question included', async () => {
    await pair(manualPairing('forecast.example.com', ADMIN_TOKEN));
    down.add('https:');
    await loadForecast().catch(() => {});
    expect(forecastServer.blocked).not.toBeNull();
    const ask = vi.fn(async (_p: InsecurePrompt) => true);
    const { pairing } = await pair(manualPairing('forecast.example.com', ADMIN_TOKEN), { confirmInsecure: ask });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0].level).toBe('public');
    expect(pairing.url).toBe('http://forecast.example.com');
    expect(forecastServer.blocked).toBeNull();
  });

  test('a server agreed over http is never treated as a downgrade', async () => {
    down.add('https:');
    await pair(manualPairing(HOME, ADMIN_TOKEN), { confirmInsecure: async () => true });
    const r = await loadForecast();
    expect(r.stale).toBe(false);
    expect(forecastServer.blocked).toBeNull();
  });
});

describe('the client guard and older pairings', () => {
  test('an http pairing without an agreement sends no key', async () => {
    forecastServer.loaded = true;
    forecastServer.pairing = { url: HOME, token: ADMIN_TOKEN, role: 'admin', pairedAt: 1 };
    await expect(loadForecast()).rejects.toBeInstanceOf(InsecureRefused);
    await expect(logVisit('2026-12-20T07:00:00')).rejects.toBeInstanceOf(InsecureRefused);
    expect(keyed()).toHaveLength(0);
  });

  test('a pairing saved by an older version over http: kept, but no key goes out until https works or the user agrees', async () => {
    await Preferences.set({ key: 'cheaphunter-forecast-server', value: JSON.stringify({ url: HOME, token: ADMIN_TOKEN, role: 'admin', pairedAt: 1 }) });
    expect(await loadPairing()).toMatchObject({ url: HOME });
    down.add('https:');
    await expect(loadForecast()).rejects.toBeInstanceOf(InsecureRefused);
    expect(keyed()).toHaveLength(0);
    const ask = vi.fn(async () => true);
    await recheckConnection({ confirmInsecure: ask });
    expect(ask).toHaveBeenCalledTimes(1);
    expect((await loadForecast()).stale).toBe(false);
  });

  test('...or, if the server has https now, moves to https without asking', async () => {
    await Preferences.set({ key: 'cheaphunter-forecast-server', value: JSON.stringify({ url: HOME, token: ADMIN_TOKEN, role: 'admin', pairedAt: 1 }) });
    await loadPairing();
    const ask = vi.fn(async () => true);
    await recheckConnection({ confirmInsecure: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(forecastServer.pairing?.url).toBe('https://192.168.50.20:8080');
  });

  test('a saved address no version should have written is dropped with a notice', async () => {
    await Preferences.set({ key: 'cheaphunter-forecast-server', value: JSON.stringify({ url: 'http://0xC0A83201', token: ADMIN_TOKEN, role: 'admin', pairedAt: 1 }) });
    expect(await loadPairing()).toBeNull();
    expect(forecastServer.notice).toMatch(/Pair again/);
    expect(calls).toHaveLength(0);
  });
});

describe('first-run setup links', () => {
  const LINK = 'https://forecast.example.com/setup?code=ABC-DEF-GHJ';

  test('a pasted setup link is a setup link, not pairing data, rebuilt from its parts', () => {
    const r = readPairingInput(`  ${LINK}\n`);
    expect(r).toEqual({ kind: 'setup', link: { url: LINK, host: 'forecast.example.com', code: 'ABC-DEF-GHJ', http: false } });
  });

  test('the dash is optional, case and look-alike letters are forgiven (as the server does)', () => {
    expect(parseSetupLink('https://forecast.example.com/setup?code=abcdefghj')?.url).toBe(LINK);
    expect(parseSetupLink('https://forecast.example.com/setup?code=abc%20def%20ghj')?.code).toBe('ABC-DEF-GHJ');
    expect(normalizeSetupCode('o1l-IOO-xyz')).toBe('011-100-XYZ');
    expect(normalizeSetupCode('ABC-DEF-GH')).toBeNull();
    expect(normalizeSetupCode('ABC-DEF-GHU')).toBeNull(); // no U in Crockford's base32
  });

  test('typed without a scheme: read as https; on a port or a sub-path; without a code', () => {
    expect(parseSetupLink('forecast.example.com/setup?code=ABC-DEF-GHJ')?.url).toBe(LINK);
    expect(parseSetupLink('https://forecast.example.com:8443/setup/?code=ABCDEFGHJ')).toMatchObject({ url: 'https://forecast.example.com:8443/setup?code=ABC-DEF-GHJ', host: 'forecast.example.com:8443' });
    expect(parseSetupLink('https://example.com/forecast/setup?code=ABC-DEF-GHJ')?.url).toBe('https://example.com/forecast/setup?code=ABC-DEF-GHJ');
    expect(parseSetupLink('https://forecast.example.com/setup')).toEqual({ url: 'https://forecast.example.com/setup', host: 'forecast.example.com', http: false });
  });

  test('nothing else from the input is carried into the link that gets opened', () => {
    const r = parseSetupLink('https://forecast.example.com/setup?token=test-token&code=ABC-DEF-GHJ&x=1#frag');
    expect(r?.url).toBe(LINK);
    expect(r?.url).not.toContain('token');
  });

  test.each([
    ['https://forecast.example.com/setup?code=ABC-DEF', SETUP_BAD_CODE],
    ['https://forecast.example.com/setup?code=', SETUP_BAD_CODE],
    ['https://forecast.example.com/setup?code=ABC-DEF-GH!', SETUP_BAD_CODE],
    ['http://YOUR-SERVER-ADDRESS/setup?code=ABC-DEF-GHJ', /YOUR-SERVER-ADDRESS/],
    ['http://0xC0A83201/setup?code=ABC-DEF-GHJ', /normal IP/],
    ['http//forecast.example.com/setup?code=ABC-DEF-GHJ', MISTYPED_SCHEME],
  ])('a malformed setup link says what is wrong: %s', (text, msg) => {
    expect(() => readPairingInput(text)).toThrow(msg);
  });

  test('http setup links are recognized but marked, so the screen refuses to open them', () => {
    expect(parseSetupLink('http://192.168.50.20/setup?code=ABC-DEF-GHJ')).toMatchObject({ http: true, url: 'http://192.168.50.20/setup?code=ABC-DEF-GHJ' });
    expect(parseSetupLink(LINK)?.http).toBe(false);
  });

  test('pairing data and other addresses are not setup links', () => {
    expect(parseSetupLink(qr())).toBeNull();
    expect(readPairingInput(qr())).toMatchObject({ kind: 'pairing', payload: { url: URL_, token: ADMIN_TOKEN } });
    expect(readPairingInput(`${URL_} ${ADMIN_TOKEN}`).kind).toBe('pairing');
    expect(parseSetupLink('https://setup')).toBeNull();
    expect(parseSetupLink('https://forecast.example.com/setupx?code=ABC-DEF-GHJ')).toBeNull();
    expect(parseSetupLink('https://forecast.example.com')).toBeNull();
    expect(parseSetupLink('ftp://forecast.example.com/setup?code=ABC-DEF-GHJ')).toBeNull();
  });

  test('a setup link typed in the address box is recognized; the key box is never used for it', () => {
    expect(readManualInput(LINK, 'test-token')).toEqual({ kind: 'setup', link: { url: LINK, host: 'forecast.example.com', code: 'ABC-DEF-GHJ', http: false } });
    expect(readManualInput(URL_, ADMIN_TOKEN)).toMatchObject({ kind: 'pairing', payload: { url: URL_ } });
  });

  test('reading a setup link contacts nothing', () => {
    readPairingInput(LINK);
    readManualInput(LINK, ADMIN_TOKEN);
    expect(calls).toEqual([]);
  });
});

describe('a server whose setup is not finished', () => {
  const unclaimed = () => ({
    status: 503,
    body: { detail: "This server isn't set up yet. Open the setup link from the server's log or installer.", setup_required: true, setup_url: '/setup' },
  });

  test('recognized from the 503 (or 403) body, explained with the hint', () => {
    const e = new HttpError(503, 'x', { setup_required: true });
    expect(isSetupRequired(e)).toBe(true);
    expect(isSetupRequired(new HttpError(403, 'x', { setup_required: true }))).toBe(true);
    expect(isSetupRequired(new HttpError(503, 'x'))).toBe(false);
    expect(isSetupRequired(new HttpError(500, 'x', { setup_required: true }))).toBe(false);
    expect(explainError(e)).toBe(SETUP_REQUIRED_MESSAGE);
    expect(SETUP_REQUIRED_MESSAGE).toMatch(/^This server isn't set up yet\. Finish setup in your browser, then scan the pairing code it shows\./);
    expect(SETUP_REQUIRED_MESSAGE).toMatch(/setup link from the server's log or the installer/);
  });

  test('pairing with it fails with that explanation, and nothing is saved', async () => {
    routes['GET /api/v1/whoami'] = unclaimed;
    const e = await pair(manualPairing(URL_, ADMIN_TOKEN)).catch((x) => x);
    expect(isSetupRequired(e)).toBe(true);
    expect(explainError(e)).toBe(SETUP_REQUIRED_MESSAGE);
    expect(forecastServer.pairing).toBeNull();
  });

  test('a paired server reset to first-run setup: the saved forecast is not shown as if fine', async () => {
    await pair(manualPairing(URL_, ADMIN_TOKEN));
    await loadForecast();
    routes['GET /api/v1/forecast'] = unclaimed;
    const e = await loadForecast().catch((x) => x);
    expect(isSetupRequired(e)).toBe(true);
  });
});

describe('replacing a pairing', () => {
  const cur = { url: URL_, token: ADMIN_TOKEN };

  test('another server: replace', () => {
    expect(replaceQuestion(cur, { url: 'https://other.example.com', token: ADMIN_TOKEN })).toMatchObject({ header: 'Replace the paired server?', ok: 'Replace' });
  });

  test('the same server with a new key: worded as a new key, not a new server', () => {
    const q = replaceQuestion(cur, { url: URL_, token: SHARE_TOKEN });
    expect(q.header).toBe('Use the new key?');
    expect(q.message).toBe(`Use this new key for ${URL_}? Cheap Hunter stops using the old one on this device.`);
    expect(q.message).not.toMatch(/instead/);
    // the same server reached over http, or with a trailing slash
    expect(replaceQuestion({ url: 'http://forecast.example.com', token: ADMIN_TOKEN }, { url: URL_, token: SHARE_TOKEN }).header).toBe('Use the new key?');
  });

  test('the same server and key: pair again', () => {
    expect(replaceQuestion(cur, { url: URL_, token: ADMIN_TOKEN }).header).toBe('Pair again?');
  });

  test('sameServer: host, port and path, any scheme', () => {
    expect(sameServer('https://forecast.example.com', 'http://forecast.example.com/')).toBe(true);
    expect(sameServer('https://forecast.example.com', 'https://forecast.example.com:8443')).toBe(false);
    expect(sameServer('https://example.com/a', 'https://example.com/b')).toBe(false);
    expect(sameServer('nonsense', URL_)).toBe(false);
  });
});

describe('the property list offline', () => {
  test('the last list is kept for the pickers, and cleared on unpair', async () => {
    await pair(manualPairing(URL_, ADMIN_TOKEN));
    expect(await cachedProperties()).toBeNull();
    const list = [{ property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }] }, { property_id: 2, name: 'South tract', cameras: [] }];
    routes['GET /api/v1/properties'] = () => ({ status: 200, body: list });
    await getProperties();
    offline = true;
    await expect(getProperties()).rejects.toThrow();
    expect((await cachedProperties())?.map((p) => p.name)).toEqual(['North tract', 'South tract']);
    await unpair();
    expect(await cachedProperties()).toBeNull();
  });
});

// ---------------------------------------------------------------- the offline copy (cache layer)

describe('the offline copy', () => {
  const allKv = async () => (await getDb()).all<{ k: string; v: string; updated: number }>('SELECT k, v, updated FROM kv');

  beforeEach(async () => {
    await pair(parsePairing(qr()));
    calls = [];
  });

  test('store and load: a good answer is saved, and comes back marked as the saved copy with when it was fetched', async () => {
    const before = Date.now();
    const fresh = await loadForecast();
    expect(fresh).toMatchObject({ stale: false });
    const saved = (await cachedForecast())!;
    expect(saved.stale).toBe(true);
    expect(saved.fetched).toBeGreaterThanOrEqual(before);
    expect(saved.forecast.animals.deer_all.name).toBe('Any deer');
    expect(saved.forecast.notes?.[0]).toMatch(/check your state's regulations/);
  });

  test('keyed per server and selection: another server never sees this one\'s copy; http and https of one server share it', async () => {
    await loadForecast();
    await loadForecast({ properties: [2] });
    const keys = (await allKv()).map((r) => r.k).filter((k) => k.startsWith('forecast-server:'));
    expect(keys.sort()).toEqual(['forecast-server:forecast.example.com|forecast|', 'forecast-server:forecast.example.com|forecast|?properties=2']);
    expect(serverCacheId('https://Forecast.Example.com:8443/cam/')).toBe('forecast.example.com:8443/cam');
    const mine = forecastServer.pairing!;
    forecastServer.pairing = { ...mine, url: 'https://other.example.com' }; // as if paired elsewhere
    expect(await cachedForecast()).toBeNull();
    forecastServer.pairing = { ...mine, url: 'http://forecast.example.com' };
    expect(await cachedForecast()).not.toBeNull();
  });

  test('only forecast data is saved: never the key', async () => {
    await pair(manualPairing(URL_, SHARE_TOKEN));
    routes['GET /api/v1/properties'] = () => ({ status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }] });
    await loadForecast();
    await getProperties();
    const rows = (await allKv()).filter((r) => r.k.startsWith('forecast-server:'));
    expect(rows.length).toBe(2);
    for (const r of rows) {
      expect(r.k + r.v).not.toContain(SHARE_TOKEN);
      expect(r.k + r.v).not.toContain(ADMIN_TOKEN);
    }
  });

  test(`bounded: only the newest ${MAX_SAVED_FORECASTS} selections are kept (the property list stays)`, async () => {
    routes['GET /api/v1/properties'] = () => ({ status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }] });
    await getProperties();
    let t = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (t += 1000));
    try {
      for (let i = 1; i <= MAX_SAVED_FORECASTS + 3; i++) await loadForecast({ properties: [i] });
    } finally {
      now.mockRestore();
    }
    const saved = (await allKv()).map((r) => r.k).filter((k) => k.includes('|forecast|'));
    expect(saved).toHaveLength(MAX_SAVED_FORECASTS);
    expect(await cachedForecast({ properties: [1] })).toBeNull(); // the oldest went first
    expect(await cachedForecast({ properties: [MAX_SAVED_FORECASTS + 3] })).not.toBeNull();
    expect(await cachedProperties()).not.toBeNull();
  });

  test.each([
    ['no signal', () => new TypeError('Failed to fetch'), /Couldn't reach the server/],
    ['a timeout', () => new Error('The operation timed out'), /didn't answer in time/],
    ['a DNS failure', () => new Error('Unable to resolve host "forecast.example.com"'), /Couldn't reach the server/],
  ])('falls back to the saved copy on %s', async (_what, err, msg) => {
    await loadForecast();
    (globalThis as any).fetch = vi.fn(async () => {
      throw err();
    });
    const r = await loadForecast();
    expect(r.stale).toBe(true);
    expect(r.error).toMatch(msg);
    expect(r.forecast.animals.deer_all.name).toBe('Any deer');
  });

  test.each([500, 502, 503, 504])('falls back to the saved copy when the server answers %i', async (status) => {
    await loadForecast();
    routes['GET /api/v1/forecast'] = () => ({ status, body: { detail: 'boom' } });
    const r = await loadForecast();
    expect(r.stale).toBe(true);
    expect(r.cause).toBeInstanceOf(HttpError);
  });

  test.each([
    ['401 (a changed or revoked key)', () => ({ status: 401, body: { detail: 'missing or wrong API token' } })],
    ['403 (the key may no longer see the forecast)', () => ({ status: 403, body: { detail: 'not allowed' } })],
    ['a server reset to first-run setup', () => ({ status: 503, body: { detail: 'not set up', setup_required: true } })],
  ])('%s: the server\'s saved copies and property list are deleted, nothing stale is returned', async (_what, refused) => {
    routes['GET /api/v1/properties'] = () => ({ status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }] });
    await getProperties();
    await loadForecast();
    await loadForecast({ properties: [1] });
    routes['GET /api/v1/forecast'] = refused;
    const e = await loadForecast().catch((x) => x);
    expect(isRefused(e)).toBe(true);
    expect(await cachedForecast()).toBeNull();
    expect(await cachedForecast({ properties: [1] })).toBeNull();
    expect(await cachedProperties()).toBeNull();
    // and offline afterward there's nothing old to show
    offline = true;
    await expect(loadForecast()).rejects.toThrow();
  });

  test('a refused key on the property list clears the saved copies too', async () => {
    await loadForecast();
    routes['GET /api/v1/properties'] = () => ({ status: 401, body: { detail: 'missing or wrong API token' } });
    await expect(getProperties()).rejects.toBeInstanceOf(HttpError);
    expect(await cachedForecast()).toBeNull();
  });

  test('an answer that comes back after the pairing changed is not saved', async () => {
    let release: (() => void) | undefined;
    routes['GET /api/v1/forecast'] = () => ({ status: 200, body: singleForecast });
    const slow = (globalThis as any).fetch;
    (globalThis as any).fetch = vi.fn(async (...a: any[]) => {
      await new Promise<void>((r) => (release = r));
      return slow(...a);
    });
    const pending = loadForecast();
    while (!release) await new Promise((r) => setTimeout(r, 0));
    forecastServer.pairing = { ...forecastServer.pairing!, url: 'https://other.example.com' };
    release!();
    await pending;
    expect((await allKv()).filter((r) => r.k.startsWith('forecast-server:'))).toEqual([]);
  });

  test('copies saved by an older version (no server in the key) are kept, under the paired server, with their time', async () => {
    const db = await getDb();
    await db.run('INSERT INTO kv (k, v, updated) VALUES (?, ?, ?)', 'forecast-server:default', JSON.stringify(singleForecast), 1_000);
    await db.run('INSERT INTO kv (k, v, updated) VALUES (?, ?, ?)', 'forecast-server:?properties=2', JSON.stringify(singleForecast), 2_000);
    await db.run('INSERT INTO kv (k, v, updated) VALUES (?, ?, ?)', 'forecast-server:properties', JSON.stringify([{ property_id: 2, name: 'South tract' }]), 1_000);
    resetLaunchStateForTests();
    expect((await cachedForecast())?.fetched).toBe(1_000);
    expect((await cachedForecast({ properties: [2] }))?.fetched).toBe(2_000);
    expect((await cachedProperties())?.map((p) => p.name)).toEqual(['South tract']);
    expect((await allKv()).map((r) => r.k).filter((k) => k.startsWith('forecast-server:') && !k.includes('|'))).toEqual([]);
  });

  test('a damaged saved copy reads as none', async () => {
    const db = await getDb();
    await db.run('INSERT INTO kv (k, v, updated) VALUES (?, ?, ?)', 'forecast-server:forecast.example.com|forecast|', 'null', 1_000);
    expect(await cachedForecast()).toBeNull();
  });
});

describe('past hours in a saved copy', () => {
  const hours = [
    { ts: '2026-12-19T06:00:00', p: 0.1 },
    { ts: '2026-12-20T06:00:00', p: 0.2 },
    { ts: '2026-12-20T07:00:00', p: 0.3 },
    { ts: '2026-12-21T06:00:00', p: 0.4 },
  ];

  test('dayRows with now: earlier days left out, passed hours marked', () => {
    const rows = dayRows(hours, 7, new Date(2026, 11, 20, 7, 30));
    expect(rows.map((r) => r.date)).toEqual(['2026-12-20', '2026-12-21']);
    expect(rows[0].hours.map((h) => !!h.past)).toEqual([true, false]);
    expect(rows[1].hours[0].past).toBeUndefined();
    // without now: everything, as before
    expect(dayRows(hours).map((r) => r.date)).toEqual(['2026-12-19', '2026-12-20', '2026-12-21']);
  });

  test('upcomingWindows drops windows that have ended, keeps one under way', () => {
    const ws = [
      { start: '2026-12-20T06:00:00', end: '2026-12-20T08:00:00', p: 0.3 },
      { start: '2026-12-20T16:00:00', end: '2026-12-20T18:00:00', p: 0.2 },
    ];
    expect(upcomingWindows(ws, new Date(2026, 11, 20, 7))).toHaveLength(2);
    expect(upcomingWindows(ws, new Date(2026, 11, 20, 9))).toEqual([ws[1]]);
    expect(upcomingWindows(ws, new Date(2026, 11, 21))).toEqual([]);
  });
});

test("Android's own words for a dropped connection read as a connection problem, not as code", () => {
  for (const m of ['unexpected end of stream on com.android.okhttp.Address@1a69a5b6', 'Connection reset', 'Broken pipe', 'Software caused connection abort'])
    expect(explainError(new Error(m))).toMatch(/Couldn't reach the server|didn't answer in time/);
});

describe('photos waiting for a camera (GET /status waiting_for_camera)', () => {
  test('a plain note for one or more; nothing for none, a missing field or junk', () => {
    expect(waitingForCameraNote({ waiting_for_camera: { total: 1, storages: [{ storage: 2, photos: 1 }] } })).toBe(
      '1 photo at the top of a storage is waiting for a camera.',
    );
    const many = { total: 2400, storages: [{ storage: 1, photos: 400 }, { storage: 2, photos: 2000 }] };
    expect(waitingForCameraNote({ waiting_for_camera: many })).toBe(`${(2400).toLocaleString()} photos at the top of a storage are waiting for a camera.`);
    expect(waitingForCameraNote({ waiting_for_camera: 3 })).toBe('3 photos at the top of a storage are waiting for a camera.');
    for (const v of [0, -3, NaN, '5', null, undefined, {}, { total: 0, storages: [] }, { total: '4' }])
      expect(waitingForCameraNote({ waiting_for_camera: v })).toBeNull();
    expect(waitingForCameraNote({})).toBeNull();
    expect(waitingForCameraNote(null)).toBeNull();
  });
});

test("a best sit's chance is shown rounded and never as 100% (a rough guess, like the web app); other odds are plain", () => {
  expect([0.42, 0.034, 0.994, 0.995, 0.999, 1].map(sitPct)).toEqual(['42%', '3%', '99%', '99%', '99%', '99%']);
  expect(pct(0.999)).toBe('100%');   // plain percentages (usual odds, the grid's hover text) are left as they were
});

// ---------------------------------------------------------------- pairing codes (the server's Add another device)

describe('pairing codes', () => {
  const CODE = 'ABCD-EFGH-JKMN';
  const DEVICE_TOKEN = 'chd_test-device-token';
  const codeQr = (o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: URL_, code: CODE, role: 'admin', ...o });
  beforeEach(() => {
    let used = false;
    routes['POST /api/v1/pair/redeem'] = (c) => {
      if (used || c.body?.code !== CODE) return { status: 400, body: { detail: "That pairing code didn't work: it's used already, ran out (codes last 10 minutes) or was mistyped. Make a new one under Connect your phone." } };
      used = true;
      return { status: 200, body: { token: DEVICE_TOKEN, role: 'admin', device_id: 1 } };
    };
    const who = routes['GET /api/v1/whoami'];
    routes['GET /api/v1/whoami'] = (c) => (c.headers.Authorization === `Bearer ${DEVICE_TOKEN}` ? { status: 200, body: { role: 'admin' } } : who(c));
    routes['DELETE /api/v1/pair'] = () => ({ status: 204 });
  });

  test('reads a code QR and a typed code (loosely written)', () => {
    expect(parsePairing(codeQr())).toMatchObject({ url: URL_, token: '', code: CODE, role: 'admin' });
    expect(manualPairing(URL_, 'abcd efgh jkmn')).toMatchObject({ token: '', code: CODE });
    expect(manualPairing(URL_, 'oooo-iiii-llll').code).toBe('0000-1111-1111');
    expect(manualPairing(URL_, ADMIN_TOKEN)).toMatchObject({ token: ADMIN_TOKEN });
    expect(manualPairing(URL_, ADMIN_TOKEN).code).toBeUndefined();
    expect(() => parsePairing(codeQr({ code: 'nope' }))).toThrow(/doesn't look right/);
  });

  test('pairing swaps the code for this device’s own key, sent only after health; never the code as a key', async () => {
    const { pairing } = await pair(parsePairing(codeQr()));
    const seen = calls.map((c) => `${c.method} ${new URL(c.url).pathname}`);
    expect(seen).toEqual(['GET /api/v1/health', 'POST /api/v1/pair/redeem', 'GET /api/v1/whoami']);
    expect(calls[1].body).toEqual({ code: CODE, name: 'CheapHunter app' });
    expect(calls[1].headers.Authorization).toBeUndefined();
    expect(calls[2].headers.Authorization).toBe(`Bearer ${DEVICE_TOKEN}`);
    expect(pairing).toMatchObject({ url: URL_, token: DEVICE_TOKEN, role: 'admin' });
  });

  test('a used code is refused with the server’s words, and nothing is saved', async () => {
    await pair(parsePairing(codeQr()));
    await unpair();
    await expect(pair(parsePairing(codeQr()))).rejects.toMatchObject({ status: 400 });
    expect(forecastServer.pairing).toBeNull();
  });

  test('disconnecting forgets the device key on the server; the admin key is never sent there', async () => {
    await pair(parsePairing(codeQr()));
    calls = [];
    await unpair();
    const forget = calls.filter((c) => new URL(c.url).pathname === '/api/v1/pair');
    expect(forget.map((c) => [c.method, c.headers.Authorization])).toEqual([['DELETE', `Bearer ${DEVICE_TOKEN}`]]);
    await pair(parsePairing(qr()));
    calls = [];
    await unpair();
    expect(calls.filter((c) => new URL(c.url).pathname === '/api/v1/pair')).toEqual([]);
  });
});
