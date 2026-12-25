/** The selected spot's card and the "Which spot?" chooser on the map. Demo spots only. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@ionic/vue', () => ({ useIonRouter: () => router }));
const dialogs = vi.hoisted(() => ({ choose: vi.fn(async (..._a: unknown[]): Promise<string | null> => 'walk'), toast: vi.fn(), showAlert: vi.fn() }));
vi.mock('../../src/composables/dialogs', () => dialogs);
const deleteSpot = vi.hoisted(() => ({ deleteSpotWithUndo: vi.fn(async (..._a: unknown[]) => 'undone') }));
vi.mock('../../src/composables/deleteSpot', () => deleteSpot);
const shareSpot = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/shareSpot', () => ({ shareSpot }));
const openInMapApp = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/mapApp', () => ({ openInMapApp }));
const copyText = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/lib/platform/share', () => ({ copyText }));

import SpotCard from '../../src/components/SpotCard.vue';
import SpotChooser from '../../src/components/SpotChooser.vue';
import { landChoice, landChoices } from '../../src/lib/landCard';
import { forecastServer } from '../../src/lib/forecastServer';
import { mapBus } from '../../src/lib/mapBus';
import { deleteWaypoint, draftWaypoint, getWaypoint, insertWaypoint, type Waypoint } from '../../src/lib/markups';
import { serverIdOf } from '../../src/lib/spotLink';
import { spotAdjust } from '../../src/lib/spotAdjust';

const URL_ = 'https://forecast.example.com';
const parcel = {
  key: 'tn:1', kind: 'parcel' as const, owner: 'DOE JANE', owner2: 'DOE JOHN', mail: '123 SAMPLE RD, ANYTOWN', site: '456 SAMPLE LN',
  value: 120000, legal: 'LOT 4', unit_name: null, parcel_no: 'DEMO-0001', cls: 'private', acres: 18.92,
};
const publicLand = { key: 'padus:1', kind: 'public' as const, owner: 'State Fish & Wildlife', unit_name: 'Catoosa WMA (demo)', parcel_no: null, cls: 'state', acres: 59000 };
const spot = (over: Partial<Waypoint> = {}): Waypoint => ({ ...draftWaypoint(-108.45, 33.3, 'stand', 'North blind'), id: 'wp1', facing: 45, ...over });
const btn = (w: ReturnType<typeof mount>, t: string) => w.get(`[data-test="${t}"]`);

beforeEach(() => {
  mapBus.reset();
  router.push.mockClear();
  dialogs.choose.mockClear();
  shareSpot.mockClear();
  openInMapApp.mockClear();
  copyText.mockClear();
  deleteSpot.deleteSpotWithUndo.mockClear();
  forecastServer.pairing = null;
});

describe('<SpotCard>', () => {
  test('icon, name, type and facing', () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    expect(w.text()).toContain('North blind');
    expect(w.text()).toContain('Tree Stand');
    expect(w.text()).toContain('NE · 45°');
  });
  test('one Edit: the quick edit in the card, with "All details" (the spot page) inside it', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    expect(w.findAll('button').filter((b) => /edit/i.test(b.text()))).toHaveLength(1);
    await btn(w, 'spot-edit').trigger('click');
    expect(w.emitted('adjust')).toHaveLength(1);
    expect(router.push).not.toHaveBeenCalled();
    await btn(w, 'quick-details').trigger('click');
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/spot/wp1'));
    expect(dialogs.choose).not.toHaveBeenCalled(); // nothing changed: nothing to ask
    expect(w.find('[data-test="spot-adjust-panel"]').exists()).toBe(false);
  });
  test('All details after a change saves it on the way, with no "Keep your changes?" sheet (A14)', async () => {
    await insertWaypoint(spot());
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-edit').trigger('click');
    await btn(w, 'quick-name').setValue('Oak stand');
    await btn(w, 'quick-details').trigger('click');
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/spot/wp1'));
    expect(dialogs.choose).not.toHaveBeenCalled();
    expect(w.emitted('saved')).toHaveLength(1);
    expect((await getWaypoint('wp1'))?.name).toBe('Oak stand');
    await deleteWaypoint('wp1');
  });
  test('All details with a blank name: stays in the quick edit and says why (nothing lost, nothing asked)', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-edit').trigger('click');
    await btn(w, 'quick-name').setValue('  ');
    await btn(w, 'quick-details').trigger('click');
    await flushPromises();
    expect(router.push).not.toHaveBeenCalled();
    expect(dialogs.choose).not.toHaveBeenCalled();
    expect(w.find('[data-test="spot-adjust-panel"]').exists()).toBe(true);
    spotAdjust.cancel();
  });
  test('Delete is on the card (red, last); it asks first and offers Undo, and Undo selects the spot again', async () => {
    const s = spot();
    const w = mount(SpotCard, { props: { spot: s } });
    const del = btn(w, 'spot-delete');
    expect(del.classes()).toContain('danger');
    expect(w.findAll('.spot-acts .act').at(-1)!.attributes('data-test')).toBe('spot-delete');
    await del.trigger('click');
    expect(deleteSpot.deleteSpotWithUndo).toHaveBeenCalledWith(s, expect.objectContaining({ onBack: expect.any(Function) }));
    const { onBack } = deleteSpot.deleteSpotWithUndo.mock.calls[0][1] as { onBack: (w: Waypoint) => void };
    onBack(s);
    expect(mapBus.selectedSpot).toBe('wp1');
  });
  test('✕ Close emits close; Measure emits measure', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-close').trigger('click');
    await btn(w, 'spot-measure').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    expect(w.emitted('measure')).toHaveLength(1);
  });
  test('Navigate: pick a travel mode, then navigation starts (truck also opens the map app)', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-nav').trigger('click');
    await vi.waitFor(() => expect(mapBus.navTarget).toMatchObject({ id: 'wp1', mode: 'walk', coord: [-108.45, 33.3] }));
    expect(openInMapApp).not.toHaveBeenCalled();
    dialogs.choose.mockResolvedValueOnce('truck');
    await btn(w, 'spot-nav').trigger('click');
    await vi.waitFor(() => expect(openInMapApp).toHaveBeenCalled());
    mapBus.setNavTarget(null);
    dialogs.choose.mockResolvedValueOnce(null);
    await btn(w, 'spot-nav').trigger('click');
    await Promise.resolve();
    expect(mapBus.navTarget).toBeNull();
  });
  test('no Copy (the coordinates are in Share); Share uses the usual share sheet', async () => {
    const s = spot();
    const w = mount(SpotCard, { props: { spot: s } });
    expect(w.find('[data-test="spot-copy"]').exists()).toBe(false);
    await btn(w, 'spot-share').trigger('click');
    expect(shareSpot).toHaveBeenCalledWith(s);
  });
  test('Forecast: only for a linked camera spot with the admin access key', async () => {
    const cam = spot({ icon: 'camera', name: 'Creek camera', serverCamera: 'cam-a', serverId: serverIdOf({ url: URL_ }) });
    expect(mount(SpotCard, { props: { spot: cam } }).find('[data-test="spot-forecast"]').exists()).toBe(false);
    forecastServer.pairing = { url: URL_, token: 't', role: 'share' } as any;
    expect(mount(SpotCard, { props: { spot: cam } }).find('[data-test="spot-forecast"]').exists()).toBe(false);
    forecastServer.pairing = { url: URL_, token: 't', role: 'admin' } as any;
    expect(mount(SpotCard, { props: { spot: spot() } }).find('[data-test="spot-forecast"]').exists()).toBe(false);
    const w = mount(SpotCard, { props: { spot: cam } });
    await btn(w, 'spot-forecast').trigger('click');
    expect(router.push).toHaveBeenCalledWith('/forecast?camera=cam-a');
  });
});

describe('<SpotChooser>', () => {
  const spots = [spot({ id: 'a', icon: 'camera', name: 'Creek camera' }), spot({ id: 'b', icon: 'feeder', name: 'Corn feeder' })];
  test('lists the stacked spots; a tap picks one; Cancel cancels', async () => {
    const w = mount(SpotChooser, { props: { rows: spots } });
    expect(w.text()).toContain('Which spot?');
    expect(w.text()).toContain('Creek camera');
    expect(w.text()).toContain('Trail Camera');
    expect(w.text()).toContain('Corn feeder');
    await btn(w, 'choose-b').trigger('click');
    expect(w.emitted('pick')![0]).toEqual([spots[1]]);
    await btn(w, 'chooser-cancel').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
  });
});

describe('<SpotChooser> with long names that start the same (A5)', () => {
  test('each whole name is there, on up to 2 lines (no one-line cut that makes two rows look the same)', () => {
    const long = (n: number) => `North ridge ladder stand above the creek bottom, number ${n} by the old fence`;
    const w = mount(SpotChooser, { props: { rows: [spot({ id: 'a', name: long(1) }), spot({ id: 'b', name: long(2) })] } });
    expect(w.findAll('.item .nm').map((n) => n.text())).toEqual([long(1), long(2)]);
    expect(w.findAll('.item .nm').map((n) => n.attributes('title'))).toEqual([long(1), long(2)]);
    const css = readFileSync(resolve(__dirname, '../../src/components/SpotChooser.vue'), 'utf8');
    const nm = css.slice(css.indexOf('\n.nm {'), css.indexOf('}', css.indexOf('\n.nm {')));
    expect(nm).toContain('-webkit-line-clamp: 2;');
    expect(nm).not.toContain('white-space: nowrap');
  });
});

describe('<SpotChooser> where land overlaps ("Which one?")', () => {
  test('a row per piece of land, then the spots; named by public land name or parcel ID, never the owner', async () => {
    const rows = [...landChoices([publicLand, parcel], [-84.86, 36.08]), spot({ id: 'a', name: 'Ridge stand' })];
    const w = mount(SpotChooser, { props: { rows } });
    expect(w.text()).toContain('Which one?');
    expect(w.findAll('.item .nm').map((n) => n.text())).toEqual(['Parcel DEMO-0001', 'Catoosa WMA (demo)', 'Ridge stand']);
    expect(w.text()).toMatch(/Tax parcel · 18\.9 ac/);
    for (const bad of ['DOE', 'SAMPLE', 'ANYTOWN', '120000', 'LOT 4']) expect(w.html()).not.toContain(bad);
    await btn(w, 'choose-land-tn:1').trigger('click');
    expect(w.emitted('pick')![0]).toEqual([rows[0]]);
    await btn(w, 'chooser-cancel').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
  });
});

describe('taps never fall through to the map', () => {
  const host = (inner: unknown, props: Record<string, unknown>, onMap: () => void) =>
    defineComponent({ setup: () => () => h('div', { class: 'map', onClick: onMap, onPointerdown: onMap, onTouchstart: onMap, onMousedown: onMap }, [h(inner as any, props)]) });
  for (const [name, comp, props, sel] of [
    ['card', SpotCard, { spot: spot() }, ['spot-card', 'spot-close', 'spot-measure', 'spot-share']],
    ['chooser', SpotChooser, { rows: [spot({ id: 'a' }), spot({ id: 'b' })] }, ['spot-chooser', 'choose-a', 'chooser-cancel']],
    ['land chooser', SpotChooser, { rows: [landChoice(parcel, [0, 0]), spot({ id: 'a' })] }, ['spot-chooser', 'choose-land-tn:1', 'choose-a', 'chooser-cancel']],
  ] as const) {
    test(name, async () => {
      const onMap = vi.fn();
      const w = mount(host(comp, props, onMap), { attachTo: document.body });
      for (const s of sel) for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart']) await w.get(`[data-test="${s}"]`).trigger(ev);
      expect(onMap).not.toHaveBeenCalled();
      w.unmount();
    });
  }
});
