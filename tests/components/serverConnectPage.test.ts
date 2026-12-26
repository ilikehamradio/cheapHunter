// The server shell's Connect your phone screen against a fake server (fetch is faked; codes, devices and the address
// are made up). One-time codes only: the admin access key is never asked for, fetched or shown.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const hooks = vi.hoisted(() => ({ leave: [] as (() => void)[], pushed: [] as string[] }));
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: (f: () => void) => hooks.leave.push(f),
  useIonRouter: () => ({ push: (p: string) => hooks.pushed.push(p), navigate: vi.fn() }),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { deviceLine, minSec, NO_CODE, normalizeDevices, normalizePairCode } from '../../src/server/admin';
import ConnectPage from '../../src/server/views/ConnectPage.vue';

type Call = { method: string; path: string };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>';
const dev = (id: number, o: object = {}) => ({ device_id: id, label: `Tablet ${id}`, created_at: '2026-12-20T08:00:00', last_used_at: '2026-12-24T19:30:00', this: false, ...o });

beforeEach(() => {
  calls = [];
  hooks.leave.length = 0;
  hooks.pushed.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const c = { method: init.method ?? 'GET', path: new URL(url).pathname };
      calls.push(c);
      const a = answer(c);
      return new Response(JSON.stringify('body' in a ? a.body : {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => {
  hooks.leave.forEach((f) => f());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  await flushPromises();
};

describe('junk from the server', () => {
  test.each([undefined, null, '', 'abc', 7, [], {}, { code: 12 }, { code: 'short' }, { code: 'ABCD-EFGH' }, { code: '<b>AB-CD</b>' }, { code: 'ABCD-EFGH-JKLM-NOPQ' }])('no usable code in %j: a plain sentence, not a crash', (raw) => {
    expect(() => normalizePairCode(raw)).toThrow(NO_CODE);
  });

  test('a code is cleaned: time left kept sane, a bad address dropped, only a real SVG becomes a picture', () => {
    const c = normalizePairCode({ code: ' abcd-efgh-2345 ', expires_in: 600, url: 'https://forecast.example.com', svg: SVG });
    expect(c).toMatchObject({ code: 'ABCD-EFGH-2345', expiresIn: 600, url: 'https://forecast.example.com' });
    expect(c.qr).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
    for (const svg of [null, 7, '', '<script>alert(1)</script>', 'javascript:alert(1)', '<img src=x onerror=alert(1)>', 'x'.repeat(10) + SVG])
      expect(normalizePairCode({ code: 'ABCD-EFGH-2345', svg }).qr).toBeNull();
    for (const expires_in of [undefined, null, 'soon', -5, 0, NaN]) expect(normalizePairCode({ code: 'ABCD-EFGH-2345', expires_in }).expiresIn).toBe(600);
    expect(normalizePairCode({ code: 'ABCD-EFGH-2345', expires_in: 1e9 }).expiresIn).toBe(3600);
    for (const url of [null, 5, '', 'javascript:alert(1)', 'forecast.example.com', 'https://x y', 'https://a"><b>']) expect(normalizePairCode({ code: 'ABCD-EFGH-2345', url }).url).toBe('');
  });

  test.each([undefined, null, 'x', 3, [], {}, { devices: 'none' }, { devices: [null, 5, 'x', {}, { device_id: 'a' }, { device_id: 0 }, { device_id: -2 }, { device_id: 1.5 }], code_left: 'x' }])('devices from %j: an empty list', (raw) => {
    expect(normalizeDevices(raw)).toEqual({ devices: [], codeLeft: 0 });
  });

  test('devices: a missing name, bad dates and a repeated id are handled; the key is never part of a row', () => {
    const r = normalizeDevices({
      devices: [dev(3), dev(3, { label: 'Again' }), { device_id: 4, label: '', created_at: 'Feb 30', last_used_at: null, this: 'yes', token: 'never-kept', token_hash: 'never-kept' }, dev(5, { label: 'x'.repeat(300), this: true })],
      code_left: 412.6,
    });
    expect(r.devices.map((d) => d.id)).toEqual([3, 4, 5]);
    expect(r.devices[1]).toEqual({ id: 4, label: 'A device', added: null, lastUsed: null, thisOne: false });
    expect(r.devices[2].label).toHaveLength(80);
    expect(r.devices[2].thisOne).toBe(true);
    expect(JSON.stringify(r)).not.toContain('never-kept');
    expect(r.codeLeft).toBeCloseTo(412.6);
  });

  test('the line under a device and the time left read plainly', () => {
    const day = (d: string) => d.slice(5);
    expect(deviceLine({ added: '2026-12-20', lastUsed: '2026-12-24' }, day)).toBe('Added 12-20 · last used 12-24');
    expect(deviceLine({ added: '2026-12-20', lastUsed: '2026-12-20' }, day)).toBe('Added 12-20');
    expect(deviceLine({ added: '2026-12-20', lastUsed: null }, day)).toBe('Added 12-20 · not used yet');
    expect(deviceLine({ added: null, lastUsed: null }, day)).toBe('not used yet');
    expect([600, 65.9, 9, 0, -3, NaN, Infinity].map(minSec)).toEqual(['10:00', '1:05', '0:09', '0:00', '0:00', '0:00', '0:00']);
  });
});

describe('Connect your phone', () => {
  test('opens with one button and the added devices; never asks the server for the admin key', async () => {
    answer = () => ({ body: { devices: [dev(1), dev(2, { this: true })], code_left: 0 } });
    const w = mount(ConnectPage);
    await settle();
    expect(w.find('[data-test=connect-go]').text()).toBe('Connect a phone or tablet');
    expect(w.find('[data-test=connect-code]').exists()).toBe(false);
    expect(w.find('[data-test=device-1]').text()).toContain('Added Dec 20 · last used Dec 24');
    expect(w.find('[data-test=device-remove-1]').exists()).toBe(true);
    expect(w.find('[data-test=device-2]').text()).toContain('(this one)');
    expect(w.find('[data-test=device-remove-2]').exists()).toBe(false); // can't sign yourself out by accident
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /web/api/devices']);
    expect(w.html()).not.toMatch(/access key<\/code>|••••/);
  });

  test('a code: QR, the code, a countdown; it closes by itself when the device connects', async () => {
    let list = [dev(1)], waiting = 0;
    answer = (c) => {
      if (c.method === 'POST') {
        waiting = 600;
        return { body: { code: 'ABCD-EFGH-2345', expires_in: 600, url: 'https://forecast.example.com', svg: SVG } };
      }
      return { body: { devices: list, code_left: waiting } };
    };
    const w = mount(ConnectPage);
    await settle();
    await w.find('[data-test=connect-go]').trigger('click');
    await settle();
    expect(w.find('[data-test=connect-num]').text()).toBe('ABCD-EFGH-2345');
    expect(w.find('[data-test=connect-code] img').attributes('src')).toMatch(/^data:image\/svg\+xml/);
    expect(w.find('[data-test=connect-left]').text()).toContain('10:00');
    expect(w.find('[data-test=connect-code]').text()).toContain('Scan the code');
    expect(w.find('[data-test=connect-code]').text()).toContain('https://forecast.example.com');
    await settle(2000);
    expect(w.find('[data-test=connect-left]').text()).toContain('9:58');
    list = [dev(7, { label: 'Kitchen tablet', last_used_at: null }), dev(1)];
    waiting = 0;
    await settle(3000);
    expect(w.find('[data-test=connect-code]').exists()).toBe(false);
    expect(w.find('[data-test=connect-note]').text()).toBe('Connected: Kitchen tablet');
    expect(w.find('[data-test=device-7]').text()).toContain('Kitchen tablet');
    const n = calls.length;
    await settle(20000); // done: it stops asking
    expect(calls.length).toBe(n);
  });

  test('no address set on the server: no QR, the typed way with this page’s own address', async () => {
    answer = (c) => (c.method === 'POST' ? { body: { code: 'ABCD-EFGH-2345', expires_in: 600, url: '', svg: null } } : { body: { devices: [], code_left: 600 } });
    const w = mount(ConnectPage);
    await settle();
    expect(w.find('[data-test=connect-none]').exists()).toBe(true);
    await w.find('[data-test=connect-go]').trigger('click');
    await settle();
    expect(w.find('[data-test=connect-code] img').exists()).toBe(false);
    expect(w.find('[data-test=connect-noqr]').text()).toContain('Type the address');
    expect(w.find('[data-test=connect-noqr]').text()).toContain(location.origin);
  });

  test('the code runs out, is replaced somewhere else, or is stopped: each said plainly, the button comes back', async () => {
    let waiting = 600;
    answer = (c) => (c.method === 'POST' ? { body: { code: 'ABCD-EFGH-2345', expires_in: 5 } } : { body: { devices: [], code_left: waiting } });
    const w = mount(ConnectPage);
    await settle();
    await w.find('[data-test=connect-go]').trigger('click');
    await settle(6000);
    expect(w.find('[data-test=connect-note]').text()).toMatch(/^That code ran out/);
    expect(w.find('[data-test=connect-go]').exists()).toBe(true);

    answer = (c) => (c.method === 'POST' ? { body: { code: 'ABCD-EFGH-2345', expires_in: 600 } } : { body: { devices: [], code_left: waiting } });
    await w.find('[data-test=connect-go]').trigger('click');
    await settle();
    waiting = 0;
    await settle(3000);
    expect(w.find('[data-test=connect-note]').text()).toMatch(/^That code was replaced or stopped working/);

    waiting = 600;
    await w.find('[data-test=connect-go]').trigger('click');
    await settle();
    await w.find('[data-test=connect-cancel]').trigger('click');
    await settle();
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/web/api/pairing/code')).toBe(true);
    expect(w.find('[data-test=connect-code]').exists()).toBe(false);
    expect(w.find('[data-test=connect-go]').exists()).toBe(true);
  });

  test.each([
    [{ status: 429, body: { detail: 'Too many codes. Wait a few minutes, then try again.' } }, 'No code was made. Too many codes. Wait a few minutes, then try again.'],
    [{ status: 500, body: {} }, 'No code was made. The server had a problem (HTTP 500).'],
    [{ status: 200, body: { code: 'nope' } }, `No code was made. ${NO_CODE}`],
    [{ status: 200, body: null }, `No code was made. ${NO_CODE}`],
  ])('no code (%j): the reason, and the button still there', async (a, words) => {
    answer = (c) => (c.method === 'POST' ? a : { body: { devices: [], code_left: 0 } });
    const w = mount(ConnectPage);
    await settle();
    await w.find('[data-test=connect-go]').trigger('click');
    await settle();
    expect(w.find('[data-test=connect-error]').text()).toBe(words);
    expect(w.find('[data-test=connect-go]').exists()).toBe(true);
    expect(w.find('[data-test=connect-code]').exists()).toBe(false);
  });

  test('Remove takes the device off at once; if the server says no it comes back in its place with the reason', async () => {
    let fail = true;
    answer = (c) => (c.method === 'DELETE' ? (fail ? { status: 500, body: {} } : { body: { ok: true } }) : { body: { devices: [dev(1), dev(2), dev(3)], code_left: 0 } });
    const w = mount(ConnectPage);
    await settle();
    const names = () => w.findAll('[data-test^=device-]:not([data-test^=device-remove])').map((d) => d.attributes('data-test'));
    w.find('[data-test=device-remove-2]').trigger('click');
    await w.vm.$nextTick();
    expect(names()).toEqual(['device-1', 'device-3']);
    await settle();
    expect(names()).toEqual(['device-1', 'device-2', 'device-3']);
    expect(w.find('[data-test=connect-error]').text()).toMatch(/^Tablet 2 wasn’t removed\./);
    fail = false;
    await w.find('[data-test=device-remove-2]').trigger('click');
    await settle();
    expect(names()).toEqual(['device-1', 'device-3']);
    expect(w.find('[data-test=connect-note]').text()).toBe('Removed: Tablet 2. It’s signed out.');
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/web/api/devices/2', '/web/api/devices/2']);
  });

  test('a device already gone on the server (404) just stays off the list', async () => {
    answer = (c) => (c.method === 'DELETE' ? { status: 404, body: { detail: 'no such device' } } : { body: { devices: [dev(1)], code_left: 0 } });
    const w = mount(ConnectPage);
    await settle();
    await w.find('[data-test=device-remove-1]').trigger('click');
    await settle();
    expect(w.find('[data-test=device-1]').exists()).toBe(false);
    expect(w.find('[data-test=connect-error]').exists()).toBe(false);
  });

  test('the list can’t be read: said plainly, and a code can still be made', async () => {
    answer = (c) => (c.method === 'POST' ? { body: { code: 'ABCD-EFGH-2345', expires_in: 600 } } : { status: 503, body: {} });
    const w = mount(ConnectPage);
    await settle();
    expect(w.find('[data-test=connect-error]').text()).toMatch(/The server had a problem/);
    await w.find('[data-test=connect-go]').trigger('click');
    await settle();
    expect(w.find('[data-test=connect-num]').text()).toBe('ABCD-EFGH-2345');
  });

  test('sharing with a buddy is one tap away (a read-only key, not a device)', async () => {
    answer = () => ({ body: { devices: [], code_left: 0 } });
    const w = mount(ConnectPage);
    await settle();
    await w.find('[data-test=connect-share]').trigger('click');
    expect(hooks.pushed).toEqual(['/forecast/share']);
  });
});
