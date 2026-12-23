/** Quick edit on the selected spot's card: facing and field of view, live cone preview, Save / Cancel / back / empty tap. */
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push: vi.fn() }), useBackButton: vi.fn() }));
vi.mock('../../src/composables/dialogs', () => ({ choose: vi.fn(), toast: vi.fn(), showAlert: vi.fn() }));
vi.mock('../../src/composables/shareSpot', () => ({ shareSpot: vi.fn() }));
vi.mock('../../src/composables/mapApp', () => ({ openInMapApp: vi.fn() }));
vi.mock('../../src/lib/platform/share', () => ({ copyText: vi.fn() }));
const db = vi.hoisted(() => ({ rows: new Map<string, unknown>(), updated: [] as unknown[] }));
vi.mock('../../src/lib/markups', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/markups')>()),
  getWaypoint: vi.fn(async (id: string) => db.rows.get(id) ?? null),
  updateWaypoint: vi.fn(async (w: { id: string }) => {
    db.updated.push(w);
    db.rows.set(w.id, w);
  }),
}));
const props = vi.hoisted(() => ({ list: null as unknown }));
vi.mock('../../src/lib/forecastServer', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/forecastServer')>()),
  cachedProperties: vi.fn(async () => props.list),
}));

import SpotCard from '../../src/components/SpotCard.vue';
import { mapTapClosesSpot, spotBackHandler } from '../../src/composables/spotSelection';
import { facingGeoJSON } from '../../src/map/layers';
import { forecastServer } from '../../src/lib/forecastServer';
import { mapBus } from '../../src/lib/mapBus';
import { draftWaypoint, type Waypoint } from '../../src/lib/markups';
import { adjustChanged, previewSpots, saveAdjust, serverNote, spotAdjust } from '../../src/lib/spotAdjust';
import { serverIdOf } from '../../src/lib/spotLink';

const URL_ = 'https://forecast.example.com';
const spot = (over: Partial<Waypoint> = {}): Waypoint => ({
  ...draftWaypoint(-108.45, 33.3, 'stand', 'Ridge stand'), id: 'wp1', facing: 300, fov: null, notes: 'keep me', ...over,
});
const coneFacing = (spots: Waypoint[], sel: string) => facingGeoJSON(previewSpots(spots), sel).features[0]?.properties;

beforeEach(() => {
  mapBus.reset();
  spotAdjust.cancel();
  db.rows.clear();
  db.updated = [];
  props.list = null;
  forecastServer.pairing = null;
  forecastServer.loaded = true;
});

describe('live preview', () => {
  test('the cone follows the values being edited; Cancel puts the old one back', () => {
    const s = [spot(), spot({ id: 'wp2', facing: 90 })];
    spotAdjust.open(s[0]);
    spotAdjust.setFacing(120);
    spotAdjust.setFov(140);
    expect(coneFacing(s, 'wp1')).toMatchObject({ facing: 120, fov: 140 });
    expect(previewSpots(s)[1]).toBe(s[1]); // the others untouched
    spotAdjust.cancel();
    expect(coneFacing(s, 'wp1')).toMatchObject({ facing: 300, fov: 100 });
  });
  test('"No direction" (cleared): no cone while editing', () => {
    const s = [spot()];
    spotAdjust.open(s[0]);
    spotAdjust.setFacing(null);
    expect(facingGeoJSON(previewSpots(s), 'wp1').features).toHaveLength(0);
    expect(adjustChanged()).toBe(true);
  });
  test('changed: facing, or fov with a facing; values typed back to the start are no change', () => {
    spotAdjust.open(spot());
    expect(adjustChanged()).toBe(false);
    spotAdjust.setFacing(301);
    expect(adjustChanged()).toBe(true);
    spotAdjust.setFacing(660); // normalized: 300
    expect(adjustChanged()).toBe(false);
    spotAdjust.setFov(90);
    expect(adjustChanged()).toBe(true);
  });
});

describe('Save', () => {
  test('writes facing and fov to the spot, keeps the rest, closes the panel', async () => {
    db.rows.set('wp1', spot());
    spotAdjust.open(spot());
    spotAdjust.setFacing(45);
    spotAdjust.setFov(70);
    const v = mapBus.dataVersion;
    const r = await saveAdjust();
    expect(r?.saved).toMatchObject({ id: 'wp1', facing: 45, fov: 70, notes: 'keep me', name: 'Ridge stand' });
    expect(db.updated).toHaveLength(1);
    expect(spotAdjust.editing).toBeNull();
    expect(mapBus.dataVersion).toBe(v + 1);
  });
  test('the spot was deleted meanwhile: nothing written', async () => {
    spotAdjust.open(spot());
    spotAdjust.setFacing(45);
    expect(await saveAdjust()).toBeNull();
    expect(db.updated).toHaveLength(0);
  });
});

describe('Android back and taps on the map', () => {
  test('back cancels the quick edit first (the selection stays), then unselects', () => {
    mapBus.selectSpot('wp1');
    spotAdjust.open(spot());
    spotAdjust.setFacing(10);
    const next = vi.fn();
    const h = spotBackHandler(() => true, ref(null));
    h(next);
    expect(spotAdjust.editing).toBeNull();
    expect(mapBus.selectedSpot).toBe('wp1');
    h(next);
    expect(mapBus.selectedSpot).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });
  test('empty map tap, nothing changed: closes the panel only (no parcel), the selection stays', () => {
    mapBus.selectSpot('wp1');
    spotAdjust.open(spot());
    const ask = vi.fn();
    expect(mapTapClosesSpot(ref(null), ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(spotAdjust.editing).toBeNull();
    expect(mapBus.selectedSpot).toBe('wp1');
  });
  test('empty map tap with changes: asks, and keeps the edit open meanwhile (nothing lost)', () => {
    mapBus.selectSpot('wp1');
    spotAdjust.open(spot());
    spotAdjust.setFacing(10);
    const ask = vi.fn();
    expect(mapTapClosesSpot(ref(null), ask)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(spotAdjust.editing?.facing).toBe(10);
    expect(mapBus.selectedSpot).toBe('wp1');
  });
});

describe('server note (linked cameras)', () => {
  const was = { facing: 60, fov: null };
  test('only for a linked camera with the admin key', () => {
    expect(serverNote(false, { facing: 300, fov: null }, was)).toBeNull();
    expect(serverNote(true, { facing: 300, fov: null }, was)).toMatch(/Send to your server from Edit/);
  });
  test('against the server copy kept on the phone: differs or not', () => {
    expect(serverNote(true, { facing: 300, fov: null }, was, { facing: 300, fov: null })).toBeNull();
    expect(serverNote(true, { facing: 300, fov: null }, was, { facing: 60, fov: null })).not.toBeNull();
    expect(serverNote(true, { facing: 300, fov: 70 }, was, { facing: 300, fov: null })).not.toBeNull();
    // a server that keeps no fov: only the facing counts
    expect(serverNote(true, { facing: 300, fov: 70 }, was, { facing: 300 })).toBeNull();
  });
  test('no server copy: when the values changed', () => {
    expect(serverNote(true, was, was)).toBeNull();
  });
});

describe('<SpotCard> quick edit', () => {
  test('Direction opens the panel in the card; the slider moves the preview; Cancel closes with nothing saved', async () => {
    const s = spot();
    const w = mount(SpotCard, { props: { spot: s } });
    expect(w.get('[data-test="spot-adjust"]').text()).toContain('WNW · 300°');
    await w.get('[data-test="spot-adjust"]').trigger('click');
    expect(w.emitted('adjust')).toHaveLength(1);
    expect(w.find('[data-test="spot-adjust-panel"]').exists()).toBe(true);
    expect(w.find('[data-test="spot-nav"]').exists()).toBe(false); // the actions make room
    expect(w.find('[data-test="spot-close"]').exists()).toBe(false); // Cancel or Save, not ✕
    expect(w.get('[data-test="quick-save"]').attributes('disabled')).toBeDefined();
    const slider = w.get('[data-test="facing-slider"]');
    (slider.element as HTMLInputElement).value = '200';
    await slider.trigger('input');
    expect(spotAdjust.editing?.facing).toBe(200);
    expect(w.get('[data-test="quick-save"]').attributes('disabled')).toBeUndefined();
    await w.get('[data-test="quick-cancel"]').trigger('click');
    expect(spotAdjust.editing).toBeNull();
    expect(db.updated).toHaveLength(0);
    expect(w.find('[data-test="spot-nav"]').exists()).toBe(true);
  });
  test('type the field of view in its box; Save writes it and emits saved', async () => {
    db.rows.set('wp1', spot());
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-adjust"]').trigger('click');
    const box = w.get('[data-test="fov-degrees"]');
    await box.setValue('140');
    expect(spotAdjust.editing?.fov).toBe(140);
    await w.get('[data-test="quick-save"]').trigger('click');
    await flushPromises();
    expect(db.updated).toEqual([expect.objectContaining({ facing: 300, fov: 140 })]);
    expect(w.emitted('saved')).toHaveLength(1);
    expect(w.find('[data-test="quick-note"]').exists()).toBe(false); // not a linked camera
  });
  test('a linked camera (admin): saved on the phone only, with the note; nothing sent', async () => {
    const cam = spot({ icon: 'camera', name: 'Creek camera', facing: 60, serverCamera: 'cam-a', serverId: serverIdOf({ url: URL_ }) });
    db.rows.set('wp1', cam);
    forecastServer.pairing = { url: URL_, token: 'demo-admin-key', role: 'admin', pairedAt: 0, checkedAt: 0 } as never;
    props.list = [{ property_id: 1, name: 'Demo tract', cameras: [{ camera: 'cam-a', name: 'Creek camera', lat: 33.3, lon: -108.45, facing: 60, fov: null }] }];
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const w = mount(SpotCard, { props: { spot: cam } });
    await w.get('[data-test="spot-adjust"]').trigger('click');
    await w.get('[data-test="facing-degrees"]').setValue('300');
    await w.get('[data-test="quick-save"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="quick-note"]').text()).toBe('Saved on this phone. Send to your server from Edit.');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  test('a spot with no direction: the button says Set direction', () => {
    const w = mount(SpotCard, { props: { spot: spot({ facing: null }) } });
    expect(w.get('[data-test="spot-adjust"]').text()).toContain('Set direction');
  });
});
