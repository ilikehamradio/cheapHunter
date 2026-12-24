/** Tracks and Areas & lines: a labeled "On map" switch, a More menu with Rename, Share and Delete (A18, A33). Real SQL. */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }));
vi.mock('@ionic/vue', () => ({ useIonRouter: () => router, onIonViewWillEnter: (f: () => void) => onMounted(f) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_p, { slots }) => () => h('div', [slots.default?.()]) }),
}));
vi.mock('../../src/components/GpsMeter.vue', () => ({ default: defineComponent({ setup: () => () => h('div') }) }));
const dialogs = vi.hoisted(() => ({
  choose: vi.fn(async (..._a: unknown[]): Promise<string | null> => null),
  confirmDialog: vi.fn(async () => true),
  promptDialog: vi.fn(async (..._a: unknown[]): Promise<string | null> => null),
  showAlert: vi.fn(),
}));
vi.mock('../../src/composables/dialogs', () => dialogs);
const share = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/lib/platform/share', () => ({ shareFile: share }));

import { getDb } from '../../src/lib/db';
import { listShapes, saveShape } from '../../src/lib/markups';
import { mapBus } from '../../src/lib/mapBus';
import AreasPage from '../../src/views/AreasPage.vue';
import TracksPage from '../../src/views/TracksPage.vue';

beforeEach(async () => {
  const db = await getDb();
  for (const t of ['tracks', 'track_points', 'shapes']) await db.run(`DELETE FROM ${t}`);
  await db.run(`INSERT INTO tracks (id, name, color, started, ended, distance) VALUES ('t1', 'Walk in', '#f00', 0, 600000, 800)`);
  await db.run(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('t1', 1, 33.3, -108.45), ('t1', 2, 33.301, -108.449)`);
  dialogs.choose.mockReset();
  dialogs.promptDialog.mockReset();
  mapBus.setNavTarget(null);
});

test('a track row says "On map" under its switch, has no bare trash can, and More lists every action', async () => {
  const w = mount(TracksPage);
  await flushPromises();
  expect(w.find('.onmap').text()).toBe('On map');
  expect(w.find('input[type=checkbox]').attributes('aria-label')).toBe('Show Walk in on the map');
  expect(w.find('[aria-label="Delete"]').exists()).toBe(false);
  dialogs.choose.mockResolvedValueOnce(null);
  await w.find('[data-test=track-menu-t1]').trigger('click');
  const opts = (dialogs.choose.mock.calls[0][1] as { text: string; destructive?: boolean }[]);
  expect(opts.map((o) => o.text)).toEqual(['Show on map', 'Rename', 'Navigate back to its start', 'Share (GPX file)', 'Delete']);
  expect(opts.at(-1)!.destructive).toBe(true);
});

test('Rename saves a trimmed new name; Navigate points the map back at the first point', async () => {
  const w = mount(TracksPage);
  await flushPromises();
  dialogs.choose.mockResolvedValueOnce('rename');
  dialogs.promptDialog.mockResolvedValueOnce('  Morning sit  ');
  await w.find('[data-test=track-menu-t1]').trigger('click');
  await flushPromises();
  expect(w.find('.row .name').text()).toBe('Morning sit');

  dialogs.choose.mockResolvedValueOnce('nav');
  await w.find('[data-test=track-menu-t1]').trigger('click');
  await flushPromises();
  expect(mapBus.navTarget).toMatchObject({ coord: [-108.45, 33.3], mode: 'walk' });
  expect(router.navigate).toHaveBeenCalledWith('/', 'back', 'replace');
});

test('Areas & lines: More has Show, Rename, Share, Delete and Rename works', async () => {
  await saveShape('Food plot', 'polygon', [[-108.45, 33.3], [-108.44, 33.3], [-108.44, 33.31]]);
  const [s] = await listShapes();
  const w = mount(AreasPage);
  await flushPromises();
  const more = w.find(`[data-test=area-menu-${s.id}]`);
  expect(more.text()).toContain('More');
  dialogs.choose.mockResolvedValueOnce('rename');
  dialogs.promptDialog.mockResolvedValueOnce('North plot');
  await more.trigger('click');
  await flushPromises();
  expect((dialogs.choose.mock.calls[0][1] as { text: string }[]).map((o) => o.text)).toEqual(['Show on map', 'Rename', 'Share (GPX file)', 'Delete']);
  expect(w.find('.row .name').text()).toBe('North plot');
  dialogs.choose.mockResolvedValueOnce('share');
  await w.find(`[data-test=area-menu-${s.id}]`).trigger('click');
  await flushPromises();
  expect(share).toHaveBeenCalledWith('exports/north-plot.gpx', expect.objectContaining({ mime: 'application/gpx+xml' }));
});
