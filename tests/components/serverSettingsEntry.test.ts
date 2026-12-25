// The "Server settings" entry on the forecast server screen: the admin access key only, never a share key.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const opened = vi.hoisted(() => [] as { url: string; code: string }[]);
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: vi.fn(),
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: { create: vi.fn(async () => ({ present: async () => {}, onDidDismiss: async () => ({ role: 'cancel' }) })) },
  useBackButton: vi.fn(),
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/lib/platform/serverPage', () => ({
  openServerPage: vi.fn(async (url: string, code: string) => {
    opened.push({ url, code });
    return true;
  }),
  clearServerPage: vi.fn(async () => {}),
}));

import { forecastServer } from '../../src/lib/forecastServer';
import ForecastPairPage from '../../src/views/ForecastPairPage.vue';

const URL_ = 'https://forecast.example.com';
const ADMIN = 'test-admin-token-1234';
let urls: string[];

beforeEach(async () => {
  await Preferences.clear();
  opened.length = 0;
  urls = [];
  forecastServer.loaded = true;
  forecastServer.pairing = null;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    urls.push(url);
    const ok = (init.headers?.Authorization ?? '') === `Bearer ${ADMIN}`;
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (new URL(url).pathname === '/api/v1/admin/web-signin') return res(ok ? 200 : 403, ok ? { code: 'abc123', expires_in: 60 } : { detail: 'no' });
    return res(404, {});
  });
});

async function show() {
  const w = mount(ForecastPairPage);
  await flushPromises();
  return w;
}

test('shown for the admin access key, and opens the server page with a code', async () => {
  forecastServer.pairing = { url: URL_, token: ADMIN, role: 'admin', pairedAt: 1 };
  const w = await show();
  const row = w.find('[data-test="server-settings"]');
  expect(row.exists()).toBe(true);
  expect(row.element.tagName).toBe('BUTTON');
  expect(row.text()).toContain('Server settings');
  await row.trigger('click');
  await flushPromises();
  expect(opened).toEqual([{ url: `${URL_}/app-signin`, code: 'abc123' }]);
  expect(urls.every((u) => !u.includes(ADMIN))).toBe(true);
  w.unmount();
});

test('never shown for a share key', async () => {
  forecastServer.pairing = { url: URL_, token: 'chs_x', role: 'share', scopes: ['forecast'], pairedAt: 1 };
  const w = await show();
  expect(w.find('[data-test="server-settings"]').exists()).toBe(false);
  expect(w.text()).not.toContain('Server settings');
  w.unmount();
});

test('not shown when nothing is paired', async () => {
  const w = await show();
  expect(w.find('[data-test="server-settings"]').exists()).toBe(false);
  w.unmount();
});
