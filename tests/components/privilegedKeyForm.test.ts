// A Privileged key on the "Share with someone" screen: the kind of key, the property that must be picked, the checklist,
// its note once per server, "Who are they?", and an older server without any of it. All made up.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: { create: vi.fn(async () => ({ present: async () => {}, onDidDismiss: async () => ({ role: 'confirm' }) })) },
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
const copied = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/platform/share', () => ({ shareText: vi.fn(), copyText: vi.fn(async (t: string) => void copied.push(t)), openExternal: vi.fn() }));

import CameraPlaces from '../../src/components/CameraPlaces.vue';
import { forecastServer } from '../../src/lib/forecastServer';
import ForecastSharePage from '../../src/views/ForecastSharePage.vue';
import { SERVER_TIERS } from '../fixtures/shareTiers';

const ALL_BUT_PEOPLE = ['forecast', 'activity', 'photos', 'gallery', 'save', 'patterns', 'places'];
const PLACES = [
  { property_id: 1, name: 'Gila ridge', cameras: [{ camera: 'cam-a', name: 'Creek crossing', lat: 33.3, lon: -108.45, facing: 90 }] },
  { property_id: 2, name: 'West Fork', cameras: [{ camera: 'cam-c', name: 'Water hole', lat: null, lon: null }] },
];
let keys: any[], accepted: any, older: boolean, properties: any, status: number;
const sent: { method: string; path: string; body?: any }[] = [];
beforeEach(() => {
  keys = [];
  accepted = null;
  older = false;
  properties = PLACES;
  status = 201;
  sent.length = copied.length = 0;
  forecastServer.loaded = true;
  forecastServer.blocked = null;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'test-admin-token', role: 'admin', pairedAt: 1 };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const path = new URL(url).pathname, method = init.method ?? 'GET', body = init.body ? JSON.parse(init.body) : undefined;
    sent.push({ method, path, body });
    const res = (s: number, b: any) => ({ ok: s < 400, status: s, json: async () => b });
    if (path.endsWith('/properties')) return properties ? res(200, properties) : res(500, {});
    if (method === 'GET') return res(200, { scopes: {}, keys, photos_disclaimer: { version: 2, title: 'T', text: 'T', accept: 'A', points: [] }, photos_accepted: accepted, ...(older ? {} : { ...SERVER_TIERS, privileged_accepted: accepted }) });
    return res(status, status < 400 ? { key_id: 9, created_at: '2026-12-28T08:00:00', last_used_at: null, ...body, token: 'chs_made-up', pairing: null, qr_svg: null } : { detail: 'pick the property this Privileged key is for' });
  }));
});
const mounted: { unmount: () => void }[] = [];
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount());
  vi.unstubAllGlobals();
  forecastServer.pairing = null;
});
async function show() {
  const w = mount(ForecastSharePage, { attachTo: document.body });
  mounted.push(w);
  await flushPromises();
  return w;
}
type W = Awaited<ReturnType<typeof show>>;
const t = (w: W, name: string) => w.find(`[data-test="${name}"]`);
const on = (w: W) => SERVER_TIERS.tiers[1].items.map((i) => i.id).filter((id) => (t(w, `item-${id}`).element as HTMLInputElement).checked);
const press = async (w: W, title: string) => {
  await w.findAll('button').find((b) => b.text() === title)!.trigger('click');
  await flushPromises();
};
const posted = () => sent.find((s) => s.method === 'POST')?.body;
async function privileged(w: W) {
  await w.find('#new-label').setValue('Clear Creek key');
  await t(w, 'tier-privileged').setValue();
}

test('a new key is Standard; picking who they are never changes the kind of key', async () => {
  const w = await show();
  expect((t(w, 'tier-standard').element as HTMLInputElement).checked).toBe(true);
  await w.findAll('[data-test="relation-chip"]')[0].trigger('click');
  expect((t(w, 'relation').element as HTMLInputElement).value).toBe('Property owner');
  expect((t(w, 'tier-standard').element as HTMLInputElement).checked).toBe(true);
  await w.find('#new-label').setValue('Neighbor');
  await press(w, 'Make a key to send');
  expect(posted()).toEqual({ label: 'Neighbor', scopes: ['forecast'], properties: null, cameras: null, tier: 'standard', relation: 'Property owner' });
});

test('Privileged: the property has to be picked, then the note accepted, then it is sent', async () => {
  const w = await show();
  await privileged(w);
  expect(w.text()).toContain('Which property is theirs?');
  expect(on(w)).toEqual(ALL_BUT_PEOPLE);
  expect((t(w, 'places').element as HTMLSelectElement).value).toBe('');
  await press(w, 'Make a key to send');
  expect(t(w, 'place-missing').text()).toMatch(/Pick which property is theirs/);
  expect(document.activeElement?.id).toBe('new-places');
  await t(w, 'places').setValue('p2');
  await press(w, 'Make a key to send');
  expect(posted()).toBeUndefined();
  expect(t(w, 'privileged-note').text()).toContain(SERVER_TIERS.privileged_note.text);
  expect(t(w, 'privileged-note').find('[role="alert"]').text()).toContain('Check the box above');
  await t(w, 'privileged-ack').setValue(true);
  await press(w, 'Make a key to send');
  expect(posted()).toEqual({ label: 'Clear Creek key', scopes: ALL_BUT_PEOPLE, properties: [2], cameras: null, tier: 'privileged', relation: '', privileged_ack: { accept: true, version: 1 } });
});

test('the checklist: what a box needs comes and goes with it; people has its own line; nothing noted, no note', async () => {
  const w = await show();
  await privileged(w);
  await t(w, 'item-gallery').setValue(false);
  expect(on(w)).toEqual(['forecast', 'activity', 'photos', 'patterns', 'places']);
  await t(w, 'item-activity').setValue(false);
  expect(on(w)).toEqual(['forecast', 'places']);
  expect(t(w, 'privileged-note').exists()).toBe(false);
  await t(w, 'item-save').setValue(true);
  expect(on(w)).toEqual(['forecast', 'gallery', 'save', 'places']);
  expect(t(w, 'people-notice').exists()).toBe(false);
  await t(w, 'item-people').setValue(true);
  expect(t(w, 'people-notice').text()).toBe(SERVER_TIERS.people_notice);
  await t(w, 'item-save').setValue(false);
  await t(w, 'item-gallery').setValue(false);
  await t(w, 'places').setValue('all');
  await press(w, 'Make a key to send');
  expect(posted()).toEqual({ label: 'Clear Creek key', scopes: ['forecast', 'places'], properties: null, cameras: null, tier: 'privileged', relation: '' });
});

test('back to Standard: all places again, its own rows, and no note', async () => {
  const w = await show();
  await privileged(w);
  await t(w, 'tier-standard').setValue();
  expect((t(w, 'places').element as HTMLSelectElement).value).toBe('all');
  expect(t(w, 'privileged-note').exists()).toBe(false);
  expect(w.find('input[aria-label="Best times to hunt"]').exists()).toBe(true);
});

test("the property list didn't load: which places is still asked, never assumed", async () => {
  properties = null;
  const w = await show();
  await privileged(w);
  await t(w, 'privileged-ack').setValue(true);
  await press(w, 'Make a key to send');
  expect(posted()).toBeUndefined();
  expect(t(w, 'place-missing').exists()).toBe(true);
});

test('the list shows the kind and the label; editing a Privileged key down to Standard keeps the same key', async () => {
  accepted = { version: 1, at: '2026-12-28T08:00:00' };
  keys = [
    { key_id: 4, label: 'Clear Creek key', tier: 'privileged', relation: '<b>Owner</b>', scopes: ALL_BUT_PEOPLE, properties: [2], cameras: null, created_at: '2026-12-28T08:00:00', last_used_at: null },
    { key_id: 5, label: 'Cousin', tier: 'nonsense', relation: 7, scopes: ['forecast'], properties: null, cameras: null, created_at: '2026-12-28T08:00:00', last_used_at: null },
  ];
  const w = await show();
  const rows = w.findAll('.keyrow');
  expect(rows[0].text()).toContain('<b>Owner</b>');                      // as typed, never as HTML
  expect(rows[0].text()).toContain('Privileged · Everything except photos with people or vehicles · West Fork');
  expect(rows[1].text()).toContain('Standard · Best times to hunt · all my places');
  await rows[0].trigger('click');
  await w.find('#k4-label').setValue('Clear Creek');
  expect(w.findAll('[data-test="privileged-note"]')).toHaveLength(0);    // accepted already: nothing to check
  await w.find('.edit [data-test="tier-standard"]').setValue();
  await press(w, 'Save changes');
  expect(sent.find((s) => s.method === 'PATCH')).toMatchObject({
    path: '/api/v1/share-keys/4', body: { label: 'Clear Creek', tier: 'standard', relation: '<b>Owner</b>', scopes: ['forecast', 'activity', 'photos'] },
  });
});

test('an older server: no kinds of key, no label, and neither is sent', async () => {
  older = true;
  const w = await show();
  expect(t(w, 'tiers').exists() || t(w, 'relation').exists()).toBe(false);
  await w.find('#new-label').setValue('Neighbor');
  await press(w, 'Make a key to send');
  expect(posted()).toEqual({ label: 'Neighbor', scopes: ['forecast'], properties: null, cameras: null });
});

test('camera places: named, a tap copies the place, one without a place says so', async () => {
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'chs_x', role: 'share', tier: 'privileged', scopes: ['places'], pairedAt: 1 };
  const w = mount(CameraPlaces);
  mounted.push(w);
  await flushPromises();
  const rows = w.findAll('[data-test="camera-place"]');
  expect(rows.map((r) => r.text())).toEqual([expect.stringContaining('Gila ridge · 33.30000, -108.45000 · faces'), expect.stringContaining('West Fork · Place not set')]);
  await rows[0].trigger('click');
  await flushPromises();
  expect(copied).toEqual(['33.30000, -108.45000']);
});
