// Share keys made from the app (admin pairing only): the API calls, what's sent, what's never kept, the Share
// sheet message and the guest pasting it. The server, keys and labels are made up.
import {
  createShareKey, deleteShareKey, describeShareKey, forecastServer, listShareKeys, PairingError, parsePairing, qrImageSrc, readPairingInput, restoreShareKey, revokeShareKey, rotateShareKey, shareKeyBody, photosNoteOf,
  shareMessage, sharePairing, updateShareKey, type ShareKeyDraft,
} from '../../src/lib/forecastServer';
import { HttpError } from '../../src/lib/platform/http';

const URL_ = 'https://forecast.example.com';
const ADMIN = 'test-admin-token';
const NEW_KEY = 'chs_made-up-share-key-for-tests';
const calls: { method: string; path: string; body?: any; auth?: string }[] = [];
let status = 200;
let oldServer = false;

const row = { key_id: 3, label: 'Hunting buddy', hint: 'ests', scopes: ['forecast'], properties: null, cameras: null, created_at: '2026-12-20T08:00:00', last_used_at: null };

beforeEach(() => {
  calls.length = 0;
  status = 200;
  oldServer = false;
  forecastServer.loaded = true;
  forecastServer.blocked = null;
  forecastServer.pairing = { url: URL_, token: ADMIN, role: 'admin', pairedAt: 1 };
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path: u.pathname, body, auth: init.headers?.Authorization });
    const res = (s: number, b?: any) => ({ ok: s < 400, status: s, json: async () => b });
    if (status !== 200) return res(status, { detail: "this is a read-only share key: it can't do that" });
    if (init.method === 'GET')
      // a server that (wrongly) sent a key in the list: the app drops it anyway
      return res(200, { scopes: { forecast: 'Forecast', activity: 'Activity' }, activity_notice: 'Check your state laws.', keys: [{ ...row, token: 'chs_leak' }, { nope: 1 }] });
    if (init.method === 'POST' && /\/(revoke|restore)$/.test(u.pathname)) return oldServer ? res(404, { detail: 'Not Found' }) : res(200, { ...row, revoked_at: null });
    if (init.method === 'POST' && u.pathname.endsWith('/rotate'))
      return oldServer ? res(404, { detail: 'Not Found' }) : res(200, { ...row, token: 'chs_remade', pairing: null, qr_svg: null });
    if (init.method === 'POST') return res(201, { ...row, ...body, token: NEW_KEY, pairing: { v: 1, kind: 'cheaphunter-forecast', url: URL_, token: NEW_KEY, role: 'share' }, qr_svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' });
    if (init.method === 'PATCH') return res(200, { ...row, ...body });
    if (init.method === 'DELETE') return res(204);
    return res(404, {});
  });
});

const draft = (o: Partial<ShareKeyDraft> = {}): ShareKeyDraft => ({ label: ' Hunting buddy ', scopes: ['forecast'], properties: null, cameras: null, ...o });

test('list, make, edit and revoke call the admin share-key API with the admin access key', async () => {
  const list = await listShareKeys();
  expect(list.keys).toHaveLength(1);
  expect(list.keys[0]).not.toHaveProperty('token');
  expect(list.activity_notice).toMatch(/state/);
  const made = await createShareKey(draft());
  expect(made.token).toBe(NEW_KEY);
  await updateShareKey(3, draft({ scopes: ['forecast', 'activity'], properties: [1] }));
  await revokeShareKey(3);
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    'GET /api/v1/share-keys',
    'POST /api/v1/share-keys',
    'PATCH /api/v1/share-keys/3',
    'POST /api/v1/share-keys/3/revoke',
  ]);
  expect(calls.every((c) => c.auth === `Bearer ${ADMIN}`)).toBe(true);
  expect(calls[1].body).toEqual({ label: 'Hunting buddy', scopes: ['forecast'], properties: null, cameras: null });
  expect(calls[2].body).toEqual({ label: 'Hunting buddy', scopes: ['forecast', 'activity'], properties: [1], cameras: null });
});

test('the new key is never saved on the phone', async () => {
  const before = JSON.stringify(forecastServer.pairing);
  await createShareKey(draft());
  expect(JSON.stringify(forecastServer.pairing)).toBe(before);
  const { getDb } = await import('../../src/lib/db');
  const db = await getDb();
  const rows = await db.all('SELECT * FROM kv');
  expect(JSON.stringify(rows)).not.toContain(NEW_KEY);
});

test('a share key (403) is told plainly; nothing is retried over another route', async () => {
  status = 403;
  const e = await createShareKey(draft()).catch((x) => x);
  expect(e).toBeInstanceOf(HttpError);
  expect(calls).toHaveLength(1);
});

test('the form is checked before anything is sent', () => {
  expect(() => shareKeyBody(draft({ label: '  ' }))).toThrow(PairingError);
  expect(() => shareKeyBody(draft({ scopes: [] }))).toThrow(/Best times to hunt or Which days animals came/);
  expect(() => shareKeyBody(draft({ scopes: ['photos'] }))).toThrow(PairingError);          // photos alone show nothing
  expect(() => shareKeyBody(draft({ properties: [], cameras: [] }))).toThrow(/camera or place/);
  // photos only with activity (a key that has them keeps them); without activity they're dropped
  expect(shareKeyBody(draft({ scopes: ['photos', 'activity', 'forecast'] })).scopes).toEqual(['forecast', 'activity', 'photos']);
  expect(shareKeyBody(draft({ scopes: ['forecast', 'photos'] })).scopes).toEqual(['forecast']);
  expect(shareKeyBody(draft({ properties: [2, 2], cameras: [] }))).toMatchObject({ properties: [2], cameras: null });
  expect(shareKeyBody(draft({ scopes: ['activity', 'activity', 'admin' as any] })).scopes).toEqual(['activity']);
  expect(shareKeyBody(draft({ label: 'x'.repeat(200) })).label).toHaveLength(80);
});

test('the Share sheet message pairs when pasted whole, or just its pairing data', () => {
  const p = sharePairing({ token: NEW_KEY, pairing: null }, URL_);
  expect(p).toEqual({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: NEW_KEY, role: 'share' });
  const msg = shareMessage(p);
  expect(msg).toMatch(/read-only/);
  expect(parsePairing(msg)).toMatchObject({ url: URL_, token: NEW_KEY, role: 'share' });
  const input = readPairingInput(`  ${msg}\n`);
  expect(input.kind).toBe('pairing');
  expect(parsePairing(JSON.stringify(p)).token).toBe(NEW_KEY);
  // a damaged message says so
  expect(() => parsePairing('see {"kind":"cheaphunter-forecast", broken}')).toThrow(PairingError);
});

test("the server's own pairing data (its public address) wins; a mismatched one is not used", () => {
  const server = { v: 1 as const, kind: 'cheaphunter-forecast' as const, url: 'https://public.example.com', token: NEW_KEY, role: 'share' as const };
  expect(sharePairing({ token: NEW_KEY, pairing: server }, URL_).url).toBe('https://public.example.com');
  expect(sharePairing({ token: NEW_KEY, pairing: { ...server, token: 'other' } }, URL_).url).toBe(URL_);
});

test('the QR code is shown only as an image, and only if it is SVG', () => {
  expect(qrImageSrc('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  expect(qrImageSrc('<?xml version="1.0"?>\n<svg></svg>')).toMatch(/^data:image\/svg\+xml/);
  expect(qrImageSrc('<script>alert(1)</script>')).toBeNull();
  expect(qrImageSrc(null)).toBeNull();
});

test('what a key can see, in plain words', () => {
  const props = [{ property_id: 1, name: 'Gila ridge', cameras: [{ camera: 'cam-a', name: 'Creek crossing' }] }];
  expect(describeShareKey({ scopes: ['forecast'], properties: null, cameras: null })).toBe('Best times to hunt · all my places');
  expect(describeShareKey({ scopes: ['forecast', 'activity'], properties: [1], cameras: ['cam-a'] }, props)).toBe('Best times to hunt and Which days animals came · Gila ridge, Creek crossing');
  expect(describeShareKey({ scopes: ['activity', 'photos', 'forecast'], properties: null, cameras: null })).toBe('Best times to hunt, Which days animals came and Trail-camera photos · all my places');
});

test('restore, delete and a new key for a lost one; an older server deletes on revoke and says it is too old to remake', async () => {
  await restoreShareKey(3);
  await deleteShareKey(3);
  const remade = await rotateShareKey(3);
  expect(remade.token).toBe('chs_remade');
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /api/v1/share-keys/3/restore', 'DELETE /api/v1/share-keys/3', 'POST /api/v1/share-keys/3/rotate']);
  expect(calls.every((c) => c.auth === `Bearer ${ADMIN}`)).toBe(true);
  calls.length = 0;
  oldServer = true;
  await revokeShareKey(3);
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /api/v1/share-keys/3/revoke', 'DELETE /api/v1/share-keys/3']);
  await expect(rotateShareKey(3)).rejects.toThrow(/too old/);
});

test('a missing key is not mistaken for an older server', async () => {
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    calls.push({ method: init.method, path: new URL(url).pathname });
    return { ok: false, status: 404, json: async () => ({ detail: 'no such share key' }) };
  });
  calls.length = 0;
  await expect(revokeShareKey(9)).rejects.toBeInstanceOf(HttpError);
  expect(calls.map((c) => c.method)).toEqual(['POST']);
});

test('photos_ack goes only with photos, and only as accept true with a whole version', () => {
  const ack = { accept: true as const, version: 2 };
  expect(shareKeyBody(draft({ scopes: ['forecast', 'activity', 'photos'], photos_ack: ack })).photos_ack).toEqual(ack);
  expect(shareKeyBody(draft({ scopes: ['forecast', 'activity'], photos_ack: ack })).photos_ack).toBeUndefined();
  expect(shareKeyBody(draft({ scopes: ['forecast', 'photos'], photos_ack: ack })).photos_ack).toBeUndefined();   // photos dropped
  expect(shareKeyBody(draft({ scopes: ['activity', 'photos'], photos_ack: { accept: false as any, version: 2 } })).photos_ack).toBeUndefined();
  expect(shareKeyBody(draft({ scopes: ['activity', 'photos'], photos_ack: { accept: true, version: 1.5 } })).photos_ack).toBeUndefined();
});

test("the server's photos note: the once-per-server shape, or an older server", async () => {
  const note = { version: 2, title: 'T', text: 'Short.', accept: 'I understand.', once: 'Once.', points: ['a', 7, 'b'] };
  expect(photosNoteOf(note)).toEqual({ ...note, points: ['a', 'b'] });
  expect(photosNoteOf({ version: 1, title: 'Read this first', points: ['x'], accept: 'I have read this.' })).toBeNull();   // per-key warning
  expect(photosNoteOf(null)).toBeNull();
  const list = async (extra: object) => {
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ keys: [], scopes: {}, ...extra }) }));
    return listShareKeys();
  };
  expect((await list({})).photos).toBe('web');
  expect((await list({ photos_disclaimer: note })).photos).toBe('web');            // no photos_accepted: not that kind of server
  expect(await list({ photos_disclaimer: note, photos_accepted: null })).toMatchObject({ photos: 'note', photosAccepted: null });
  expect(await list({ photos_disclaimer: note, photos_accepted: { version: 2, at: '2026-12-22T08:00:00', by: 'owner' } }))
    .toMatchObject({ photos: 'plain', photosAccepted: { version: 2, at: '2026-12-22T08:00:00' } });
});
