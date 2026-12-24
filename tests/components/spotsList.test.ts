/** The Spots list: search, distances from you (or the map center, said so), and Share / Delete in the row's ⋮ menu. */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  onIonViewWillEnter: (f: () => void) => onMounted(f),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_p, { slots }) => () => h('div', [slots.default?.()]) }),
}));
const fix = vi.hoisted(() => ({ v: null as null | { lon: number; lat: number } }));
vi.mock('../../src/lib/platform/location', () => ({ lastKnownFix: vi.fn(async () => fix.v) }));
const dialogs = vi.hoisted(() => ({ choose: vi.fn(async (..._a: unknown[]): Promise<string | null> => null), confirmDialog: vi.fn(async () => true) }));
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

test('no red trash can on the rows: Delete is in the ⋮ menu, red, and asks again', async () => {
  const w = await page();
  expect(w.find('[aria-label^="Delete"]').exists()).toBe(false);
  dialogs.choose.mockResolvedValueOnce('delete');
  await w.find('[data-test=row-menu-b]').trigger('click');
  await flushPromises();
  const [title, opts] = dialogs.choose.mock.calls.at(-1)! as [string, { value: string; destructive?: boolean }[]];
  expect(title).toBe('Canyon camera');
  expect(opts.find((o) => o.value === 'delete')!.destructive).toBe(true);
  expect(dialogs.confirmDialog).toHaveBeenCalled();
  expect((await listWaypoints()).map((x) => x.id)).not.toContain('b');
  dialogs.choose.mockResolvedValueOnce('share');
  await w.find('[data-test=row-menu-a]').trigger('click');
  await flushPromises();
  expect(share).toHaveBeenCalledTimes(1);
});
