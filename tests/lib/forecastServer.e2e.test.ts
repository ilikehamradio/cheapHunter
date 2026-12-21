// @vitest-environment node
/**
 * End to end against a real CheapHunter Forecast server, run by hand with fake data:
 *
 *   FORECAST_E2E_URL=http://127.0.0.1:8099 FORECAST_E2E_ADMIN=<admin token> FORECAST_E2E_SHARE=<share key> \
 *     npx vitest run tests/lib/forecastServer.e2e.test.ts
 *
 * Over plain http (e.g. 127.0.0.1) the https probe fails first and the http question is answered yes here, as a
 * user would; the test checks the warning level. The share key should be limited to some cameras, and the server should have two properties. Skipped unless FORECAST_E2E_URL is set.
 * Logs one visit with the admin token.
 */
const prefs = new Map<string, string>();
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: prefs.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void prefs.set(key, value),
    remove: async ({ key }: { key: string }) => void prefs.delete(key),
  },
}));

import {
  bestWindows, cachedForecast, getProperties, getStatus, loadForecast, localIso, logVisit, manualPairing, pair, parsePairing, unpair,
} from '../../src/lib/forecastServer';

const URL_ = process.env.FORECAST_E2E_URL;
const ADMIN = process.env.FORECAST_E2E_ADMIN ?? '';
const SHARE = process.env.FORECAST_E2E_SHARE ?? '';
const d = URL_ ? describe : describe.skip;

d('live forecast server', () => {
  test('admin: pair from QR JSON, forecast, properties, status, log a visit', async () => {
    const qr = JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: ADMIN, role: 'admin' });
    const asked: string[] = [];
    const { pairing } = await pair(parsePairing(qr), { confirmInsecure: async (p) => (asked.push(p.level), true) });
    console.log('http question asked:', asked, 'url:', pairing.url);
    if (URL_!.startsWith('http:')) expect(asked).toEqual(['home']);
    expect(pairing.role).toBe('admin');
    const r = await loadForecast();
    expect(r.stale).toBe(false);
    console.log('admin forecast:', r.forecast.status, Object.keys(r.forecast.animals), r.forecast.selection);
    const props = await getProperties();
    console.log('admin properties:', props?.map((p) => `${p.property_id}:${p.name}`));
    if (props && props.length > 1) {
      const one = await loadForecast({ properties: [props[1].property_id] });
      console.log('property', props[1].property_id, 'forecast:', one.forecast.status, one.forecast.selection);
      const fc = r.forecast;
      for (const k of Object.keys(fc.animals)) console.log(k, bestWindows(fc, k).map((w) => `${w.start} ${w.p} ${w.property ?? ''}`));
    }
    const st = await getStatus();
    expect(st).toHaveProperty('queue');
    const v = await logVisit(localIso(), 'e2e test visit', props?.[0]?.property_id);
    expect(v).toHaveProperty('refill_id');
  });

  test('share key typed by hand: role from whoami; admin routes refused; offline copy', async () => {
    const { pairing } = await pair(manualPairing(URL_!, SHARE), { confirmInsecure: async () => true });
    expect(pairing.role).toBe('share');
    console.log('share pairing:', { scopes: pairing.scopes, properties: pairing.properties, cameras: pairing.cameras });
    const r = await loadForecast();
    console.log('share forecast:', r.forecast.status, r.forecast.selection);
    const props = await getProperties();
    console.log('share properties:', props?.map((p) => `${p.property_id}:${p.name}`));
    await expect(getStatus()).rejects.toMatchObject({ status: 403 });
    await expect(logVisit(localIso())).rejects.toMatchObject({ status: 403 });
    expect(await cachedForecast()).not.toBeNull();
    await unpair();
    expect(await cachedForecast()).toBeNull();
  });

  test('a wrong key is refused', async () => {
    await expect(pair(manualPairing(URL_!, 'wrong-key'), { confirmInsecure: async () => true })).rejects.toMatchObject({ status: 401 });
  });
});
