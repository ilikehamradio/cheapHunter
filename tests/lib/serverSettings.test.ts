// Server settings: the server's own web Settings inside the app, signed in with a one-time code. The admin access key goes
// only in the Authorization header of the code request, never in a web address or to the page. Made-up server and keys.
import { Preferences } from '@capacitor/preferences';

const page = vi.hoisted(() => ({ opened: [] as { url: string; code: string; title: string }[], cleared: [] as string[], closes: true }));
vi.mock('../../src/lib/platform/serverPage', () => ({
  openServerPage: vi.fn(async (url: string, code: string, title: string) => {
    page.opened.push({ url, code, title });
    return page.closes;
  }),
  clearServerPage: vi.fn(async (url: string) => {
    page.cleared.push(url);
  }),
}));

import { endServerSettings, forecastServer, manualPairing, openServerSettings, pair, PairingError, unpair } from '../../src/lib/forecastServer';
import { InsecureRefused } from '../../src/lib/platform/http';

const URL_ = 'https://forecast.example.com';
const ADMIN = 'test-admin-token-1234';
const SHARE = 'chs_test-share-token';
const CODE = 'one-time-code-abcdefghijklmnopqrstuvwxyz0123456789';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
let calls: Call[];
let mintStatus = 200;

beforeEach(async () => {
  calls = [];
  mintStatus = 200;
  page.opened.length = 0;
  page.cleared.length = 0;
  page.closes = true;
  await Preferences.clear();
  forecastServer.loaded = true;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const c: Call = { url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body };
    calls.push(c);
    const tok = (c.headers.Authorization ?? '').replace('Bearer ', '');
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    const path = `${c.method} ${new URL(url).pathname}`;
    if (path === 'GET /api/v1/health') return res(200, { ok: true, api_version: 1 });
    if (path === 'GET /api/v1/whoami') return res(200, tok === ADMIN ? { role: 'admin' } : { role: 'share', scopes: ['forecast'], cameras: null });
    if (path === 'POST /api/v1/admin/web-signin')
      return tok === ADMIN ? res(mintStatus, mintStatus === 200 ? { code: CODE, expires_in: 60, path: '/app-signin' } : { detail: 'Not Found' }) : res(403, { detail: 'read-only share key' });
    if (path === 'DELETE /api/v1/admin/web-signin') return res(tok === ADMIN ? 200 : 403, { ended: 1 });
    return res(404, { detail: 'Not Found' });
  });
});

const signinCalls = () => calls.filter((c) => c.url.includes('/admin/web-signin'));

test('admin: a code is asked for with the key in the header, and the page gets only the code', async () => {
  await pair(manualPairing(URL_, ADMIN));
  calls = [];
  await openServerSettings();
  const mint = calls[0];
  expect(mint).toMatchObject({ method: 'POST', url: `${URL_}/api/v1/admin/web-signin` });
  expect(mint.headers.Authorization).toBe(`Bearer ${ADMIN}`);
  expect(page.opened).toEqual([{ url: `${URL_}/app-signin`, code: CODE, title: 'Server settings' }]);
  // the key is never in a web address: not in any request's, not in the page's
  for (const c of calls) expect(c.url).not.toContain(ADMIN);
  expect(page.opened[0].url).not.toContain(ADMIN);
  expect(page.opened[0].url).not.toContain(CODE);
  expect(page.opened[0].code).not.toContain(ADMIN);
  expect(JSON.stringify(page.opened)).not.toContain(ADMIN);
  // the screen closed: its session ends on the server and its cookies are cleared
  expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: `${URL_}/api/v1/admin/web-signin` });
  expect(page.cleared).toContain(URL_);
});

test('a share key never asks for a code or opens the page', async () => {
  await pair(manualPairing(URL_, SHARE));
  expect(forecastServer.pairing?.role).toBe('share');
  calls = [];
  await expect(openServerSettings()).rejects.toBeInstanceOf(PairingError);
  expect(calls).toHaveLength(0);
  expect(page.opened).toHaveLength(0);
});

test('plain http without the agreement: nothing is sent and nothing opens', async () => {
  forecastServer.pairing = { url: 'http://forecast.example.com', token: ADMIN, role: 'admin', pairedAt: 1 } as any;
  await expect(openServerSettings()).rejects.toBeInstanceOf(InsecureRefused);
  expect(calls).toHaveLength(0);
  expect(page.opened).toHaveLength(0);
});

test('an older server without the feature says so', async () => {
  await pair(manualPairing(URL_, ADMIN));
  mintStatus = 404;
  await expect(openServerSettings()).rejects.toThrow(/too old/);
  expect(page.opened).toHaveLength(0);
});

test('a browser tab (web build) is left signed in until the app ends it', async () => {
  await pair(manualPairing(URL_, ADMIN));
  page.closes = false;
  calls = [];
  await openServerSettings();
  expect(signinCalls().map((c) => c.method)).toEqual(['POST']);
});

test('unpairing ends the session and forgets the cookies', async () => {
  await pair(manualPairing(URL_, ADMIN));
  calls = [];
  await unpair();
  expect(signinCalls()).toEqual([expect.objectContaining({ method: 'DELETE', headers: expect.objectContaining({ Authorization: `Bearer ${ADMIN}` }) })]);
  expect(page.cleared).toContain(URL_);
  expect(forecastServer.pairing).toBeNull();
});

test('pairing another key ends the old key\'s session', async () => {
  await pair(manualPairing(URL_, ADMIN));
  calls = [];
  await pair(manualPairing(URL_, SHARE));
  const ended = signinCalls().filter((c) => c.method === 'DELETE');
  expect(ended).toHaveLength(1);
  expect(ended[0].headers.Authorization).toBe(`Bearer ${ADMIN}`);
});

test('ending is quiet when the server is unreachable', async () => {
  await pair(manualPairing(URL_, ADMIN));
  (globalThis as any).fetch = vi.fn(async () => {
    throw new TypeError('Failed to fetch');
  });
  await expect(endServerSettings()).resolves.toBeUndefined();
  expect(page.cleared).toContain(URL_);
});
