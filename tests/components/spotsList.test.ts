/** The Spots list: search, distances from you (or the map center, said so), and Share / Delete in the row's ⋮ menu. */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }));
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => router,
  onIonViewWillEnter: (f: () => void) => onMounted(f),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_p, { slots }) => () => h('div', [slots.default?.()]) }),
}));
const fix = vi.hoisted(() => ({ v: null as null | { lon: number; lat: number } }));
vi.mock('../../src/lib/platform/location', () => ({ lastKnownFix: vi.fn(async () => fix.v) }));
const dialogs = vi.hoisted(() => ({ choose: vi.fn(async (..._a: unknown[]): Promise<string | null> => null), confirmDialog: vi.fn(async () => true), presentToast: vi.fn(async (..._a: unknown[]) => ({ onDidDismiss: async () => ({ role: 'timeout' }) })) }));
vi.mock('../../src/composables/dialogs', () => dialogs);
const share = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/shareSpot', () => ({ shareSpot: share }));

import { draftWaypoint, insertWaypoint, listWaypoints } from '../../src/lib/markups';
import { mapBus } from '../../src/lib/mapBus';
import WaypointsPage from '../../src/views/WaypointsPage.vue';

async function page() {
  const w = mount(WaypointsPage);
  await flushPromises();
  return w;
}
const names = (w: ReturnType<typeof mount>) => w.findAll('.row .name').map((n) => n.text());

beforeEach(async () => {
  for (const [id, name, icon, lat] of [['a', 'Ridge stand', 'stand', 33.31], ['b', 'Canyon camera', 'camera', 33.3], ['c', 'Elk wallow', 'scrape', 33.29]] as const) {
    await insertWaypoint({ ...draftWaypoint(-108.45, lat, icon, name), id, notes: id === 'c' ? 'Bulls at dusk' : null });
  }
});

test('search matches the name, the notes and the type', async () => {
  const w = await page();
  const q = w.find('[data-test=spots-search]');
  await q.setValue('canyon');
  expect(names(w)).toEqual(['Canyon camera']);
  await q.setValue('bulls');
  expect(names(w)).toEqual(['Elk wallow']);
  await q.setValue('tree stand');
  expect(names(w)).toEqual(['Ridge stand']);
  await q.setValue('zzzz');
  expect(w.text()).toContain('No matching spots');
});

test('distances are from you when there is a fix, else from the map center, and the screen says which', async () => {
  mapBus.center = [-108.45, 33.0];
  fix.v = { lon: -108.45, lat: 33.3 };
  let w = await page();
  expect(w.find('[data-test=spots-from]').text()).toBe('Distances are from you.');
  expect(w.text()).toMatch(/Canyon camera[\s\S]*\b0 ft\b/);
  fix.v = null;
  w = await page();
  expect(w.find('[data-test=spots-from]').text()).toContain('the map center');
});

test('no red trash can on the rows: Delete is in the ⋮ menu, red, then gone at once with Undo (no confirm)', async () => {
  const w = await page();
  expect(w.find('[aria-label^="Delete"]').exists()).toBe(false);
  dialogs.choose.mockResolvedValueOnce('delete');
  await w.find('[data-test=row-menu-b]').trigger('click');
  await flushPromises();
  const [title, opts] = dialogs.choose.mock.calls.at(-1)! as [string, { value: string; destructive?: boolean }[]];
  expect(title).toBe('Canyon camera');
  expect(opts.find((o) => o.value === 'delete')!.destructive).toBe(true);
  expect(dialogs.confirmDialog).not.toHaveBeenCalled();
  expect(dialogs.presentToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Deleted Canyon camera' }));
  expect(w.text()).not.toContain('Canyon camera');
  expect((await listWaypoints()).map((x) => x.id)).not.toContain('b');
  dialogs.choose.mockResolvedValueOnce('share');
  await w.find('[data-test=row-menu-a]').trigger('click');
  await flushPromises();
  expect(share).toHaveBeenCalledTimes(1);
});

test('row buttons say Map and More, each map button names its spot, and More offers Share, Edit, Delete (A17, A33)', async () => {
  const w = await page();
  const map = w.find('[data-test=row-map-b]');
  expect(map.text()).toContain('Map');
  expect(map.attributes('aria-label')).toBe('Show Canyon camera on the map');
  const names = w.findAll('[data-test^=row-map-]').map((b) => b.attributes('aria-label'));
  expect(new Set(names).size).toBe(names.length);
  expect(w.find('[data-test=row-menu-b]').text()).toContain('More');
  dialogs.choose.mockResolvedValueOnce('edit');
  await w.find('[data-test=row-menu-b]').trigger('click');
  await flushPromises();
  const [, opts] = dialogs.choose.mock.calls.at(-1)! as [string, { text: string }[]];
  expect(opts.map((o) => o.text)).toEqual(['Share', 'Edit', 'Delete']);
  expect(router.push).toHaveBeenCalledWith('/spot/b');
});

test('opened before the map has run (the web app reloaded on Spots): distances and Add spot use the saved map place, not the middle of the country', async () => {
  const { setSettings } = await import('../../src/lib/settings');
  mapBus.reset();
  await setSettings({ lastCenter: [-108.45, 33.3] });
  fix.v = null;
  const w = await page();
  expect(w.find('[data-test=spots-from]').text()).toContain('the map center');
  expect(w.text()).toMatch(/Canyon camera[\s\S]*\b0 ft\b/);
  expect(w.text()).not.toMatch(/\d{3,}(\.\d+)? mi/);
  await w.findAll('button').find((b) => b.text().includes('Add spot'))!.trigger('click');
  await flushPromises();
  expect(router.push).toHaveBeenLastCalledWith(expect.stringMatching(/lon=-108\.45\d*&lat=33\.3\d*/));
  await setSettings({ lastCenter: [-98.5, 39.5] });
});
