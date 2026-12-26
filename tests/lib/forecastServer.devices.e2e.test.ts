// @vitest-environment node
/**
 * End to end against a real CheapHunter Forecast server, run by hand with fake data (like forecastServer.e2e.test.ts):
 *
 *   FORECAST_E2E_URL=http://127.0.0.1:8099 FORECAST_E2E_ADMIN=<admin token> \
 *     npx vitest run tests/lib/forecastServer.devices.e2e.test.ts
 *
 * Add another device (a one-time pairing code), a device the owner removed, and a server that goes offline: the app
 * reaches it through a small local proxy that this test closes. Skipped unless FORECAST_E2E_URL is set.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const prefs = new Map<string, string>();
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: prefs.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void prefs.set(key, value),
    remove: async ({ key }: { key: string }) => void prefs.delete(key),
  },
}));

import { cachedForecast, loadForecast, loadPairing, pair, parsePairing, unpair } from '../../src/lib/forecastServer';

const URL_ = process.env.FORECAST_E2E_URL;
const ADMIN = process.env.FORECAST_E2E_ADMIN ?? '';
const d = URL_ ? describe : describe.skip;
const admin = { Authorization: `Bearer ${ADMIN}` };

async function newCode(): Promise<string> {
  const r = await fetch(`${URL_}/web/api/pairing/code`, { method: 'POST', headers: admin });
  expect(r.status).toBe(200);
  return (await r.json()).code;
}

async function devices(): Promise<{ device_id: number; label: string }[]> {
  return (await (await fetch(`${URL_}/web/api/devices`, { headers: admin })).json()).devices;
}

/** A local proxy to the server that can be shut, as a server or network going away. */
function proxy(): Promise<{ url: string; close: () => Promise<void> }> {
  const target = new URL(URL_!);
  const srv = http.createServer((req, res) => {
    const up = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({
    url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`,
    close: () => new Promise((done) => { srv.closeAllConnections(); srv.close(() => done()); }),
  })));
}

d('live forecast server: devices and offline', () => {
  test('a pairing code gives this device its own key; disconnecting forgets it on the server', async () => {
    const before = (await devices()).length;
    const code = await newCode();
    const qr = JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: URL_, code, role: 'admin' });
    const { pairing } = await pair(parsePairing(qr), { confirmInsecure: async () => true });
    expect(pairing.token.startsWith('chd_')).toBe(true);
    expect(pairing.token).not.toBe(ADMIN);
    expect((await loadForecast()).stale).toBe(false);
    expect((await devices()).length).toBe(before + 1);
    // the same code again: refused with the server's words
    await expect(pair(parsePairing(qr), { confirmInsecure: async () => true })).rejects.toBeTruthy();
    await unpair();
    expect((await devices()).length).toBe(before);
    const r = await fetch(`${URL_}/api/v1/forecast`, { headers: { Authorization: `Bearer ${pairing.token}` } });
    expect(r.status).toBe(401);
  });

  test('a device the owner removed is refused and forgets its saved forecast', async () => {
    const qr = JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: URL_, code: await newCode(), role: 'admin' });
    await pair(parsePairing(qr), { confirmInsecure: async () => true });
    expect((await loadForecast()).stale).toBe(false);
    expect(await cachedForecast()).not.toBeNull();            // a copy was saved while the key worked
    const mine = (await devices()).at(-1)!;
    expect((await fetch(`${URL_}/web/api/devices/${mine.device_id}`, { method: 'DELETE', headers: admin })).status).toBe(200);
    await expect(loadForecast()).rejects.toMatchObject({ status: 401 });
    expect(await cachedForecast()).toBeNull();                // and it's gone: a removed device shows no old data
    expect(await loadPairing()).not.toBeNull();               // still paired, so the app can say "pair again"
    await unpair();
  });

  test('a server that goes offline: the saved forecast, marked old, with a plain reason', async () => {
    const px = await proxy();
    const qr = JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: px.url, token: ADMIN, role: 'admin' });
    await pair(parsePairing(qr), { confirmInsecure: async () => true });
    const fresh = await loadForecast();
    expect(fresh.stale).toBe(false);
    await px.close();
    const old = await loadForecast();
    expect(old.stale).toBe(true);
    expect(old.forecast.status).toBe(fresh.forecast.status);
    expect(typeof old.error).toBe('string');
    expect(old.error!.length).toBeGreaterThan(10);
    expect(old.error).not.toMatch(/ECONNREFUSED|TypeError|fetch failed|undefined/);
    console.log('offline message:', old.error);
    expect(await loadPairing()).not.toBeNull();       // still paired: it comes back when the server does
    await unpair();
  });
});
