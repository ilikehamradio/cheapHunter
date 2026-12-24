// Check for new versions on the paired forecast server: reading the status fields, the notice's words, the How-to
// address and the switch's call against a fake server. The server, keys and versions are made up; GitHub is never
// contacted (the app never asks it: the server does).
import { Preferences } from '@capacitor/preferences';
import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { dismissedUpdate, dismissUpdate, howToUpdateUrl, setUpdateCheck, UPDATE_CHECK_LABEL, UPDATE_CHECK_SUB, updateInfo, updateLine, visibleUpdateLine } from '../../src/lib/serverUpdates';

const URL_ = 'https://forecast.example.com';
const ON = { version: '0.1.29', update_check: true, update_available: true, latest_version: '0.1.30', checked_at: '2026-12-20T09:00:00',
  release_url: 'https://github.com/ilikehamradio/CheapHunterForecast/releases/tag/v0.1.30' };

describe('reading the status', () => {
  test('a newer version: the notice line and the release notes', () => {
    const u = updateInfo(ON);
    expect(u).toEqual({ enabled: true, available: true, latest: '0.1.30', current: '0.1.29', checkedAt: '2026-12-20T09:00:00', notesUrl: ON.release_url });
    expect(updateLine(u)).toBe('Version 0.1.30 is out (you have 0.1.29)');
  });

  test('up to date, or the check off: no notice', () => {
    expect(updateLine(updateInfo({ ...ON, update_available: false, latest_version: '0.1.29' }))).toBeNull();
    const off = updateInfo({ ...ON, update_check: false });
    expect(off.enabled).toBe(false);
    expect(off.available).toBe(false);
    expect(off.latest).toBeNull();
    expect(updateLine(off)).toBeNull();
  });

  test('an older server without the setting: enabled is null, so no switch and no notice', () => {
    const u = updateInfo({ version: '0.1.29', data_as_of: null });
    expect(u.enabled).toBeNull();
    expect(updateLine(u)).toBeNull();
    expect(updateInfo(null).enabled).toBeNull();
    expect(updateInfo(undefined).available).toBe(false);
  });

  test('odd values are never shown: not a version, a link elsewhere', () => {
    const u = updateInfo({ ...ON, latest_version: '<b>9</b>', release_url: 'https://example.com/phish' });
    expect(u.available).toBe(false);
    expect(updateLine(u)).toBeNull();
    expect(u.notesUrl).toBe('https://github.com/ilikehamradio/CheapHunterForecast/releases');
    expect(updateInfo({ ...ON, update_available: 'yes' }).available).toBe(false);
  });

  test('the same words as the server’s web app', () => {
    expect(UPDATE_CHECK_LABEL).toBe('Check for new versions');
    expect(UPDATE_CHECK_SUB).toContain('Once a day, the server asks GitHub for the newest version number');
    expect(UPDATE_CHECK_SUB).toContain('Nothing about you is sent.');
  });

  test('the How-to is the server’s own page', () => {
    expect(howToUpdateUrl('https://forecast.example.com')).toBe('https://forecast.example.com/howto#update-the-server');
    expect(howToUpdateUrl('https://forecast.example.com/')).toBe('https://forecast.example.com/howto#update-the-server');
  });
});

describe('the switch', () => {
  let calls: { path: string; method: string; body: any; auth?: string }[] = [];
  let enabled = false;
  beforeEach(async () => {
    await Preferences.clear();
    forecastServer.loaded = false;
    forecastServer.pairing = null;
    forecastServer.blocked = null;
    resetLaunchStateForTests();
    calls = [];
    enabled = false;
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      const u = new URL(url);
      const auth = init.headers?.Authorization;
      calls.push({ path: u.pathname, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined, auth });
      const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
      if (u.hostname !== 'forecast.example.com') throw new TypeError('Failed to fetch');
      if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
      const role = auth === 'Bearer test-token' ? 'admin' : auth === 'Bearer chs_share' ? 'share' : null;
      if (!role) return res(401, {});
      if (u.pathname === '/api/v1/whoami') return res(200, { role, scopes: ['forecast'] });
      if (role !== 'admin') return res(403, {});
      if (u.pathname === '/api/v1/admin/update-check' && init.method === 'PUT') {
        enabled = JSON.parse(init.body).enabled;
        return res(200, { version: '0.1.29', update_check: enabled, update_available: false, latest_version: null, checked_at: null, release_url: null });
      }
      return res(404, {});
    });
  });

  test('admin: PUT {enabled} with the key, to the paired server only', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const u = await setUpdateCheck(true);
    expect(u.enabled).toBe(true);
    expect(enabled).toBe(true);
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put).toEqual({ path: '/api/v1/admin/update-check', method: 'PUT', body: { enabled: true }, auth: 'Bearer test-token' });
    expect((await setUpdateCheck(false)).enabled).toBe(false);
    expect(calls.every((c) => !c.path.includes('github'))).toBe(true);
  });

  test('a share key never sends it', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    await expect(setUpdateCheck(true)).rejects.toThrow(/admin access key/);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('hiding the notice (its ✕)', () => {
  beforeEach(async () => {
    await Preferences.clear();
  });

  test('hidden for that version only; a newer one shows again', async () => {
    expect(await dismissedUpdate()).toBeNull();
    await dismissUpdate('0.1.30');
    expect(await dismissedUpdate()).toBe('0.1.30');
    expect(visibleUpdateLine(updateInfo(ON), await dismissedUpdate())).toBeNull();
    expect(visibleUpdateLine(updateInfo({ ...ON, latest_version: '0.1.31' }), '0.1.30')).toBe('Version 0.1.31 is out (you have 0.1.29)');
    expect(visibleUpdateLine(updateInfo(ON), null)).toBe('Version 0.1.30 is out (you have 0.1.29)');
  });

  test('only a plain version number is saved', async () => {
    await dismissUpdate('not a version');
    expect(await dismissedUpdate()).toBeNull();
    await Preferences.set({ key: 'forecastUpdateDismissed', value: '<b>1</b>' });
    expect(await dismissedUpdate()).toBeNull();
  });
});
