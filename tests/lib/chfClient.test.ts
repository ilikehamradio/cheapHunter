// The shared, typed client (src/lib/chf) and the server shell's session: bad, missing and junk answers, every
// sign-in outcome, and the rules that keep keys out of this page's storage and cookies out of a guest's requests.
import { Preferences } from '@capacitor/preferences';
import {
  bestHours,
  CLIENT_ROUTES,
  createChfClient,
  keyFromPaste,
  normalizePatterns,
  normalizeSetupStatus,
  normalizeWhoAmI,
  oddsCards,
  oddsPct,
  oddsWhen,
  SIGNIN_EMPTY,
  SIGNIN_WRONG,
  spanHours,
} from '../../src/lib/chf/client';
import { authHeaders, COOKIE_SESSION, isCookieSession, keyHeaders, SHELL_HEADER } from '../../src/lib/chf/transport';
import {
  endHostSessionForTests,
  forecastServer,
  getForecast,
  isHosted,
  loadPairing,
  openServerSettings,
  refreshRole,
  shareMessage,
  unpair,
  upgradeToHttpsInBackground,
  useHostSession,
  webRequest,
  type ServerPairing,
} from '../../src/lib/forecastServer';
import { credentialsFor, getImage, HttpError } from '../../src/lib/platform/http';
import { fetchPhoto } from '../../src/lib/serverPhotos';

const BASE = 'https://forecast.example.com';
const reply = (status: number, body?: unknown) => ({
  ok: status < 400,
  status,
  headers: new Headers({ 'content-type': 'image/jpeg' }),
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
  blob: async () => new Blob(['x'], { type: 'image/jpeg' }),
});

let answers: Record<string, () => any> = {};
beforeEach(async () => {
  answers = {};
  (globalThis as any).fetch = vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    const a = answers[path];
    return a ? a() : reply(404, { detail: 'Not Found' });
  });
  endHostSessionForTests();
  forecastServer.pairing = null;
  forecastServer.loaded = false;
  await Preferences.clear();
});
afterEach(() => endHostSessionForTests());

const calls = () => (fetch as any).mock.calls as [string, RequestInit][];

// ---------------------------------------------------------------- transport

describe('transport', () => {
  test('a key goes in Authorization; the cookie session sends no key at all', () => {
    expect(authHeaders('abc')).toEqual({ Authorization: 'Bearer abc', Accept: 'application/json' });
    expect(keyHeaders('abc')).toEqual({ Authorization: 'Bearer abc' });
    expect(authHeaders(COOKIE_SESSION)).toEqual({ Accept: 'application/json', [SHELL_HEADER]: '1' });
    expect(keyHeaders(COOKIE_SESSION)).toEqual({ [SHELL_HEADER]: '1' });
    expect(Object.keys(authHeaders('')).map((k) => k.toLowerCase())).not.toContain('authorization');
    expect(isCookieSession('')).toBe(true);
    expect(isCookieSession('x')).toBe(false);
    expect(isCookieSession(undefined)).toBe(false);
    expect(isCookieSession(null)).toBe(false);
  });

  test('a request with a key never takes cookies along; one without takes same-origin cookies only', () => {
    expect(credentialsFor({ Authorization: 'Bearer x' })).toBe('omit');
    expect(credentialsFor({ 'X-API-Token': 'x' })).toBe('omit');
    expect(credentialsFor({ authorization: 'Bearer x' })).toBe('omit');
    expect(credentialsFor({ Accept: 'application/json' })).toBe('same-origin');
    expect(credentialsFor(undefined)).toBe('same-origin');
    expect(credentialsFor({})).toBe('same-origin');
  });

  test('photos: a guest key omits cookies, the owner cookie session sends them same-origin only', async () => {
    answers['/web/api/photos/1'] = () => reply(200);
    await getImage(`${BASE}/web/api/photos/1`, { headers: keyHeaders('guest') });
    expect(calls()[0][1].credentials).toBe('omit');
    await getImage(`${BASE}/web/api/photos/1`, { headers: keyHeaders(COOKIE_SESSION) });
    expect(calls()[1][1].credentials).toBe('same-origin');
  });
});

// ---------------------------------------------------------------- junk in, plain out

describe('normalize', () => {
  test.each([undefined, null, 'x', 7, [], {}])('setup status from %j counts as set up (unknown steps)', (raw) => {
    expect(normalizeSetupStatus(raw)).toEqual({ claimed: true, unfinished: null });
  });

  test('setup status: unclaimed, unfinished and finished', () => {
    expect(normalizeSetupStatus({ claimed: false })).toEqual({ claimed: false, unfinished: null });
    expect(normalizeSetupStatus({ claimed: true, finished: false })).toEqual({ claimed: true, unfinished: true });
    expect(normalizeSetupStatus({ claimed: true, finished: true })).toEqual({ claimed: true, unfinished: false });
    expect(normalizeSetupStatus({ claimed: 'no', finished: 'yes' })).toEqual({ claimed: true, unfinished: null });
  });

  test.each([undefined, null, 'admin', 42, [], { role: 'ADMIN' }, { role: 'owner' }, { role: null }])('whoami %j is a read-only share key', (raw) => {
    const w = normalizeWhoAmI(raw);
    expect(w.role).toBe('share');
    expect(w.scopes).toEqual([]);
  });

  test('whoami keeps only well-typed scopes and limits', () => {
    const w = normalizeWhoAmI({ role: 'admin', key_id: 3, label: 'Buddy', scopes: ['forecast', 5, null, 'activity'], properties: [1, '2', 3.5, 4], cameras: ['a', 7] });
    expect(w).toEqual({ role: 'admin', key_id: 3, label: 'Buddy', scopes: ['forecast', 'activity'], properties: [1, 4], cameras: ['a'] });
    const v = normalizeWhoAmI({ role: 'share', key_id: '3', label: '   ', properties: 'all', cameras: null });
    expect(v).toEqual({ role: 'share', scopes: [], properties: null, cameras: null });
  });

  test.each([undefined, null, 'x', [], {}, { tiles: 'many', summary: 'none', tod: [] }])('patterns from %j: empty, never a crash', (raw) => {
    const p = normalizePatterns(raw);
    expect(p.rows).toEqual([]);
    expect(p.groups).toEqual([]);
    expect(p.tiles).toEqual({ photos: null, visits: 0, cameraDays: 0, deer: 0, buck: 0, doe: 0 });
    expect(p.first).toBeNull();
    expect(p.last).toBeNull();
  });

  test('patterns: bad numbers, short rows and wrong types are cleaned or dropped', () => {
    const tod24 = Array.from({ length: 24 }, (_, h) => (h === 7 ? 0.5 : h === 18 ? 0.25 : 0));
    const p = normalizePatterns({
      tiles: { photos: 120.4, visits: -3, camera_days: NaN, deer_all: '9', buck: 1e9, doe: 2 },
      names: { doe: 'Doe', buck: 7 },
      groups: ['doe', 'buck', 'ghost', 5],
      tod: { doe: tod24, buck: [1, 2, 3], ghost: 'x', fawn: tod24.map(() => -1) },
      summary: [
        { group: 'doe', name: 'Doe', visits: 40, per_day: 0.33, most: 3, best_2h: [6, 8], best_light: 'Dawn', best_temp: 'Below 30°F', best_moon: 'Full', last: '2026-12-20T07:12:00' },
        { group: 'buck', visits: 2, per_day: -1, most: 0, best_2h: [25, 1], best_light: 7, last: 'yesterday' },
        { group: 'fawn', visits: 0 },
        { visits: 4 },
        null,
        'row',
      ],
      first: '2026-10-01',
      last: 'Feb 30',
    });
    expect(p.tiles).toEqual({ photos: 120, visits: 0, cameraDays: 0, deer: 0, buck: 1e9, doe: 2 });
    // a key that may not see photos gets no total: not "0 photos"
    expect(normalizePatterns({ tiles: { visits: 7 } }).tiles).toMatchObject({ photos: null, visits: 7 });
    expect(normalizePatterns({ tiles: { photos: 0 } }).tiles.photos).toBe(0);
    expect(p.groups).toEqual(['doe']);
    expect(Object.keys(p.tod).sort()).toEqual(['doe', 'fawn']);
    expect(p.tod.fawn.every((v) => v === 0)).toBe(true);
    expect(p.rows).toHaveLength(2);
    expect(p.rows[0]).toMatchObject({ name: 'Doe', visits: 40, bestHour: 6, light: 'Dawn', temp: 'Below 30°F', moon: 'Full', last: '2026-12-20T07:12:00' });
    expect(p.rows[1]).toMatchObject({ group: 'buck', name: 'buck', perDay: 0, most: 1, bestHour: null, light: null, last: null });
    expect(p.first).toBe('2026-10-01');
    expect(p.last).toBe('2026-10-01');
  });

  test('best hours: busiest first, ties by the earlier hour, nothing for an empty or missing row', () => {
    const row = Array(24).fill(0);
    row[18] = 0.5;
    row[7] = 0.5;
    row[6] = 0.2;
    row[12] = 0.1;
    expect(bestHours(row)).toEqual([
      { hour: 7, perDay: 0.5 },
      { hour: 18, perDay: 0.5 },
      { hour: 6, perDay: 0.2 },
    ]);
    expect(bestHours(Array(24).fill(0))).toEqual([]);
    expect(bestHours(undefined)).toEqual([]);
  });

  test('two-hour spans read like a clock, across noon and midnight', () => {
    expect(spanHours(6, 2)).toBe('6–8 AM');
    expect(spanHours(11, 2)).toBe('11 AM–1 PM');
    expect(spanHours(23, 2)).toBe('11 PM–1 AM');
    expect(spanHours(0, 2)).toBe('12–2 AM');
    expect(spanHours(17, 2)).toBe('5–7 PM');
  });

  test('odds cards: ups and downs from the learned effects, junk skipped, any-animal left out', () => {
    const fc: any = {
      animals: {
        any: { name: 'Any animal', effects: { temp: [{ value: 'Below 30°F', x: 3 }] } },
        buck: {
          name: 'Buck',
          visits: 12,
          season_per_day: 0.2,
          recent_per_day: 0.5,
          effects: {
            temp: [{ value: 'Below 30°F', x: 1.6 }, { value: '50s', x: 0.5 }, { value: '40s', x: 1.0 }, { value: null, x: 9 }, { value: 'x', x: 'big' }],
            moon: [{ value: 'Full', x: 1.3 }],
            light: [{ value: 'Dawn', x: 4 }],
            block: [{ value: 'a', x: 4 }],
            since: 'nope',
          },
        },
        doe: { name: 'Doe', n_visits: 30, season_per_day: 0, effects: null },
        coyote: { effects: { since: [{ value: '5+ days', x: 1.5 }, { value: 'odd', x: -2 }] } },
      },
    };
    const c = oddsCards(fc);
    expect(c.map((x) => x.group)).toEqual(['doe', 'buck', 'coyote']);
    const buck = c[1];
    expect(buck.up.map((u) => u.value)).toEqual(['Below 30°F', 'Full']);
    expect(buck.down.map((d) => d.value)).toEqual(['50s']);
    expect(buck.trend).toEqual({ recent: 0.5, season: 0.2 });
    expect(c[0]).toMatchObject({ visits: 30, up: [], down: [], trend: null });
    expect(c[2]).toMatchObject({ name: 'coyote', visits: 0 });
    expect(oddsCards(null)).toEqual([]);
    expect(oddsCards({ animals: 'x' } as any)).toEqual([]);
  });

  test('odds in words, as the web app says them', () => {
    expect(oddsWhen('temp', 'Below 30°F')).toBe('When it’s below 30°F');
    expect(oddsWhen('temp', '40s')).toBe('When it’s in the 40s');
    expect(oddsWhen('temp', '60°F+')).toBe('When it’s 60°F or warmer');
    expect(oddsWhen('moon', 'Full')).toBe('On a full moon');
    expect(oddsWhen('moonpos', 'Overhead')).toBe('With the moon overhead');
    expect(oddsWhen('moonpos', 'Rising or setting')).toBe('Around moonrise or moonset');
    expect(oddsWhen('since', '5+ days')).toBe('When nobody’s been there for 5+ days');
    expect(oddsWhen('since', 'weird')).toBe('Since people were there: weird');
    expect(oddsPct(1.4)).toBe(' (+40%)');
    expect(oddsPct(0.7)).toBe(' (\u221230%)');
    expect(oddsPct(1.02)).toBe('');
  });
});

// ---------------------------------------------------------------- pasting a key

describe('keyFromPaste', () => {
  test.each([
    ['abc123', 'abc123'],
    ['  abc123  \n', 'abc123'],
    ['"abc123"', 'abc123'],
    ["Here's my forecast. Key: abc123", 'abc123'],
    ['Open CheapHunter\nAccess key: abc123.', 'abc123'],
    ['{"v":1,"kind":"cheaphunter-forecast","url":"https://x","token":"tok-1","role":"share"}', 'tok-1'],
    ['Scan this: {"v":1,"url":"https://x","code":"ABCD-EFGH-JKLM"} thanks', 'ABCD-EFGH-JKLM'],
    ['ABCD-EFGH-JKLM', 'ABCD-EFGH-JKLM'],
    ['sign in with chs_AbC123xyz_-9 please', 'chs_AbC123xyz_-9'],
    [shareMessage({ v: 1, kind: 'cheaphunter-forecast', url: 'https://forecast.example.com', token: 'chs_realShareKey123', role: 'share' }), 'chs_realShareKey123'],
  ])('%j -> %j', (text, key) => expect(keyFromPaste(text)).toBe(key));

  test.each(['', '   ', 'two words here', 'x'.repeat(201), '{"v":1,"token":""}', '{"v":1}', '{broken', '<script>', undefined as any, null as any])('nothing usable in %j', (text) => {
    expect(keyFromPaste(text)).toBe('');
  });
});

// ---------------------------------------------------------------- the client against a fake server

describe('client', () => {
  const owner = () => createChfClient({ base: BASE, token: COOKIE_SESSION });

  test('every route it calls is in CLIENT_ROUTES (the server checks the same list)', () => {
    expect(new Set(CLIENT_ROUTES).size).toBe(CLIENT_ROUTES.length);
    for (const r of CLIENT_ROUTES) expect(r).toMatch(/^(GET|POST) \/(api\/v1|web\/api)\//);
  });

  test('sign in: the admin key is never kept; a share key comes back; every failure is a sentence', async () => {
    answers['/web/api/login'] = () => reply(200, { ok: true });
    expect(await owner().signIn('Key: real-admin')).toEqual({ kind: 'admin' });
    const [, init] = calls()[0];
    expect(JSON.parse(String(init.body))).toEqual({ token: 'real-admin' });
    expect(Object.keys(init.headers as object).map((k) => k.toLowerCase())).not.toContain('authorization');

    answers['/web/api/login'] = () => reply(403, { detail: "That's a read-only share key" });
    expect(await owner().signIn('guest-key')).toEqual({ kind: 'share', token: 'guest-key' });

    answers['/web/api/login'] = () => reply(401, { detail: 'wrong token' });
    expect(await owner().signIn('nope')).toEqual({ kind: 'error', message: SIGNIN_WRONG });
    answers['/web/api/login'] = () => reply(422, { detail: 'token: too long' });
    expect(await owner().signIn('nope')).toEqual({ kind: 'error', message: SIGNIN_WRONG });
    answers['/web/api/login'] = () => reply(429, { detail: 'Too many tries. Wait a minute.' });
    expect(await owner().signIn('ABCD-EFGH-JKLM')).toEqual({ kind: 'error', message: 'Too many tries. Wait a minute.' });
    answers['/web/api/login'] = () => reply(500);
    expect((await owner().signIn('x1')) as any).toMatchObject({ kind: 'error', message: expect.stringContaining('HTTP 500') });
    answers['/web/api/login'] = () => {
      throw new TypeError('Failed to fetch');
    };
    expect((await owner().signIn('x1')) as any).toMatchObject({ kind: 'error', message: expect.stringContaining("Couldn't reach") });
    expect(await owner().signIn('   ')).toEqual({ kind: 'error', message: SIGNIN_EMPTY });
  });

  test('sign out never throws, even with the server gone', async () => {
    answers['/web/api/logout'] = () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(owner().signOut()).resolves.toBeUndefined();
  });

  test('health and whoami with junk answers', async () => {
    answers['/api/v1/health'] = () => reply(200, 'hello');
    expect(await owner().health()).toEqual({ ok: false, version: null, apiVersion: null });
    answers['/api/v1/whoami'] = () => reply(200, null);
    expect((await owner().whoami()).role).toBe('share');
    answers['/api/v1/whoami'] = () => reply(401, { detail: 'Sign in first' });
    await expect(owner().whoami()).rejects.toBeInstanceOf(HttpError);
  });

  test('a cookie-session request carries no key and the shell header', async () => {
    answers['/web/api/season'] = () => reply(200, {});
    await owner().patterns('?cameras=north');
    const [url, init] = calls()[0];
    expect(url).toBe(`${BASE}/web/api/season?cameras=north`);
    const h = init.headers as Record<string, string>;
    expect(h[SHELL_HEADER]).toBe('1');
    expect(h.Authorization).toBeUndefined();
    expect(init.credentials).toBe('same-origin');
  });
});

// ---------------------------------------------------------------- the server shell's session

describe('host session (server shell)', () => {
  const owner: ServerPairing = { url: BASE, token: COOKIE_SESSION, role: 'admin', pairedAt: 1 };

  test('the session is the page itself: nothing saved, no key in headers, nothing to upgrade', async () => {
    let signedOut = 0;
    useHostSession(owner, async () => {
      signedOut++;
    });
    expect(isHosted()).toBe(true);
    expect(await loadPairing()).toEqual(owner);
    expect((await Preferences.get({ key: 'cheaphunter-forecast-server' })).value).toBeNull();
    const r = await webRequest('/season');
    expect(r.headers).toEqual({ [SHELL_HEADER]: '1' });
    expect(await upgradeToHttpsInBackground()).toBe(false);
    expect(calls()).toHaveLength(0);

    answers['/api/v1/whoami'] = () => reply(200, { role: 'admin' });
    await refreshRole();
    expect((await Preferences.get({ key: 'cheaphunter-forecast-server' })).value).toBeNull();
    expect((calls()[0][1].headers as Record<string, string>).Authorization).toBeUndefined();

    await unpair();
    expect(signedOut).toBe(1);
    expect(forecastServer.pairing).toBeNull();
    expect((await Preferences.get({ key: 'cheaphunter-forecast-server' })).value).toBeNull();
  });

  test('a guest key goes in the header, with no cookies, and its photos too', async () => {
    useHostSession({ url: BASE, token: 'guest-key', role: 'share', scopes: ['forecast', 'activity', 'photos'], pairedAt: 1 });
    answers['/api/v1/forecast'] = () => reply(200, { animals: {}, hours: [] });
    await getForecast();
    const [, init] = calls()[0];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer guest-key');
    expect(init.credentials).toBe('omit');
    answers['/web/api/photos/5/thumb'] = () => reply(200);
    (globalThis as any).URL.createObjectURL ??= () => 'blob:x';
    await fetchPhoto(5, 'thumb');
    expect(calls()[1][1].credentials).toBe('omit');
  });

  test('Server settings opens this server’s own Settings page, for the owner only', async () => {
    const assign = vi.fn();
    const loc = globalThis.location;
    Object.defineProperty(globalThis, 'location', { value: { ...loc, assign, origin: BASE }, configurable: true });
    try {
      useHostSession(owner);
      await openServerSettings();
      expect(assign).toHaveBeenCalledWith('/#settings');
      expect(calls()).toHaveLength(0); // no one-time code is made
      useHostSession({ ...owner, token: 'g', role: 'share' });
      await expect(openServerSettings()).rejects.toThrow(/admin/);
    } finally {
      Object.defineProperty(globalThis, 'location', { value: loc, configurable: true });
    }
  });
});
