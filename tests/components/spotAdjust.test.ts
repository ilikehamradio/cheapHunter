/** Quick edit on the selected spot's card: facing and field of view, live cone preview, Save / Cancel / back / empty tap. */
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push: vi.fn() }), useBackButton: vi.fn() }));
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog: vi.fn(), choose: vi.fn(), toast: vi.fn(), showAlert: vi.fn() }));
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
  const at = { lat: 33.3, lon: -108.45 };
  const was = { facing: 60, fov: null, ...at };
  const P = (facing: number, fov: number | null, more = {}) => ({ facing, fov, ...at, ...more });
  test('only for a linked camera with the admin access key', () => {
    expect(serverNote(false, P(300, null), was)).toBeNull();
    expect(serverNote(true, P(300, null), was)).toMatch(/Send to your server from Edit/);
  });
  test('against the server copy kept on the phone: differs or not', () => {
    expect(serverNote(true, P(300, null), was, { facing: 300, fov: null })).toBeNull();
    expect(serverNote(true, P(300, null), was, { facing: 60, fov: null })).not.toBeNull();
    expect(serverNote(true, P(300, 70), was, { facing: 300, fov: null })).not.toBeNull();
    // a server that keeps no fov: only the facing counts
    expect(serverNote(true, P(300, 70), was, { facing: 300 })).toBeNull();
  });
  test('the place: over 3 m from the server copy, or moved with no copy', () => {
    const movedTo = P(60, null, { lat: 33.3001 }); // about 11 m north
    expect(serverNote(true, movedTo, was, { facing: 60, fov: null, ...at })).not.toBeNull();
    expect(serverNote(true, movedTo, was, { facing: 60, fov: null, lat: 33.3001, lon: -108.45 })).toBeNull();
    expect(serverNote(true, movedTo, was)).not.toBeNull();
    expect(serverNote(true, P(60, null, { lat: 33.300001 }), was, { facing: 60, fov: null, ...at })).toBeNull(); // GPS noise
  });
  test('no server copy: when the values changed', () => {
    expect(serverNote(true, was, was)).toBeNull();
  });
});

describe('<SpotCard> quick edit', () => {
  test('Direction opens the panel in the card; the slider moves the preview; Cancel closes with nothing saved', async () => {
    const s = spot();
    const w = mount(SpotCard, { props: { spot: s } });
    expect(w.get('[data-test="spot-edit"]').text()).toBe('Edit');
    expect(w.text()).toContain('WNW · 300°');
    await w.get('[data-test="spot-edit"]').trigger('click');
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
    await w.get('[data-test="spot-edit"]').trigger('click');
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
    await w.get('[data-test="spot-edit"]').trigger('click');
    await w.get('[data-test="facing-degrees"]').setValue('300');
    await w.get('[data-test="quick-save"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="quick-note"]').text()).toBe('Saved on this phone. Send to your server from Edit.');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  test('rename: the name box replaces the title; Save writes the trimmed name, Cancel keeps the old one', async () => {
    db.rows.set('wp1', spot());
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-edit"]').trigger('click');
    const name = w.get('[data-test="quick-name"]');
    expect((name.element as HTMLInputElement).value).toBe('Ridge stand');
    await name.setValue('  Oak ridge stand ');
    expect(spotAdjust.editing?.name).toBe('  Oak ridge stand ');
    await w.get('[data-test="quick-cancel"]').trigger('click');
    expect(db.updated).toHaveLength(0);
    await w.get('[data-test="spot-edit"]').trigger('click');
    await w.get('[data-test="quick-name"]').setValue('  Oak ridge stand ');
    await w.get('[data-test="quick-save"]').trigger('click');
    await flushPromises();
    expect(db.updated).toEqual([expect.objectContaining({ name: 'Oak ridge stand', facing: 300 })]);
  });
  test('a blank or spaces-only name is refused: Save stays off, a hint says why', async () => {
    db.rows.set('wp1', spot());
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-edit"]').trigger('click');
    for (const v of ['', '   ']) {
      await w.get('[data-test="quick-name"]').setValue(v);
      expect(w.get('[data-test="quick-save"]').attributes('disabled')).toBeDefined();
      expect(w.find('[data-test="quick-name-err"]').exists()).toBe(true);
    }
    expect(await saveAdjust()).toBeNull();
    expect(spotAdjust.editing).not.toBeNull(); // still open, nothing lost
    expect(db.updated).toHaveLength(0);
  });
  test('a linked camera renamed: on the phone only, the server camera keeps its name', async () => {
    const cam = spot({ icon: 'camera', name: 'Creek camera', serverCamera: 'cam-a', serverId: serverIdOf({ url: URL_ }) });
    forecastServer.pairing = { url: URL_, token: 'k', role: 'admin', pairedAt: 0, checkedAt: 0 } as never;
    const w = mount(SpotCard, { props: { spot: cam } });
    await w.get('[data-test="spot-edit"]').trigger('click');
    await w.get('[data-test="quick-name"]').setValue('Creek camera 2');
    expect(w.get('[data-test="quick-name-hint"]').text()).toMatch(/server's camera keeps its name/);
  });
});

describe('rename on the map', () => {
  test('the label follows the typed name (blank: the saved one); Cancel puts it back', async () => {
    const { previewName } = await import('../../src/lib/spotAdjust');
    const { setMarkerName, waypointElement } = await import('../../src/map/markers');
    const el = waypointElement(spot(), () => {});
    spotAdjust.open(spot());
    spotAdjust.setName('Oak stand');
    setMarkerName(el, previewName('wp1', 'Ridge stand'));
    expect(el.querySelector('.wp-label')!.textContent).toBe('Oak stand');
    expect(el.getAttribute('aria-label')).toMatch(/^Oak stand, Tree Stand/);
    spotAdjust.setName('  ');
    expect(previewName('wp1', 'Ridge stand')).toBe('Ridge stand');
    spotAdjust.cancel();
    setMarkerName(el, previewName('wp1', 'Ridge stand'));
    expect(el.querySelector('.wp-label')!.textContent).toBe('Ridge stand');
  });
  test('a renamed spot counts as a change; the same name with spaces does not', () => {
    spotAdjust.open(spot());
    spotAdjust.setName('Ridge stand  ');
    expect(adjustChanged()).toBe(false);
    spotAdjust.setName('Ridge');
    expect(adjustChanged()).toBe(true);
  });
});

describe('move', () => {
  test('the card\'s Move: move mode at once; the cone and place follow; Save writes the new lat/lon', async () => {
    db.rows.set('wp1', spot());
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-move"]').trigger('click');
    expect(spotAdjust.editing?.moving).toMatchObject({ fromCard: true, from: [-108.45, 33.3] });
    expect(w.get('[data-test="move-distance"]').text()).toBe('not moved yet');
    expect(w.get('[data-test="move-save"]').attributes('disabled')).toBeDefined();
    spotAdjust.setPos([-108.4499, 33.3001]);
    await w.vm.$nextTick();
    expect(w.get('[data-test="move-distance"]').text()).toMatch(/^moved \d+ ft$/);
    expect(w.get('[data-test="move-coords"]').text()).toContain('33.3001');
    expect(previewSpots([spot()])[0]).toMatchObject({ lat: 33.3001, lon: -108.4499 });
    await w.get('[data-test="move-save"]').trigger('click');
    await flushPromises();
    expect(db.updated).toEqual([expect.objectContaining({ lat: 33.3001, lon: -108.4499, name: 'Ridge stand', facing: 300 })]);
    expect(spotAdjust.editing).toBeNull();
  });
  test('the card\'s Move, Cancel: back where it was and the quick edit closes; nothing saved', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-move"]').trigger('click');
    spotAdjust.setPos([-108.4, 33.4]);
    await w.vm.$nextTick();
    await w.get('[data-test="move-cancel"]').trigger('click');
    expect(spotAdjust.editing).toBeNull();
    expect(previewSpots([spot()])[0]).toMatchObject({ lat: 33.3, lon: -108.45 });
    expect(db.updated).toHaveLength(0);
  });
  test('Move in the Adjust panel: Done keeps the new place pending (Save writes it); Cancel there only undoes the move', async () => {
    db.rows.set('wp1', spot());
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-edit"]').trigger('click');
    await w.get('[data-test="quick-name"]').setValue('Oak stand');
    await w.get('[data-test="panel-move"]').trigger('click');
    spotAdjust.setPos([-108.4, 33.4]);
    await w.vm.$nextTick();
    await w.get('[data-test="move-cancel"]').trigger('click');
    expect(spotAdjust.editing).toMatchObject({ lat: 33.3, lon: -108.45, name: 'Oak stand', moving: null });
    await w.get('[data-test="panel-move"]').trigger('click');
    spotAdjust.setPos([-108.4499, 33.3001]);
    await w.vm.$nextTick();
    await w.get('[data-test="move-done"]').trigger('click');
    expect(w.get('[data-test="quick-moved"]').text()).toMatch(/moved \d+ ft/); // under the name (no row of its own before the sliders)
    await w.get('[data-test="quick-save"]').trigger('click');
    await flushPromises();
    expect(db.updated).toEqual([expect.objectContaining({ lat: 33.3001, lon: -108.4499, name: 'Oak stand' })]);
  });
  test('Android back cancels the move first (the spot goes back), then the quick edit, then the selection', () => {
    mapBus.selectSpot('wp1');
    spotAdjust.open(spot());
    spotAdjust.setFacing(10);
    spotAdjust.startMove(false);
    spotAdjust.setPos([-108.4, 33.4]);
    const next = vi.fn();
    const h = spotBackHandler(() => true, ref(null));
    h(next);
    expect(spotAdjust.editing).toMatchObject({ lat: 33.3, lon: -108.45, facing: 10, moving: null });
    h(next);
    expect(spotAdjust.editing).toBeNull();
    h(next);
    expect(mapBus.selectedSpot).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });
  test('a pending move counts as a change: an empty-map tap settles it (saves it, A14) instead of dropping it', () => {
    mapBus.selectSpot('wp1');
    spotAdjust.open(spot());
    spotAdjust.startMove(true);
    expect(adjustChanged()).toBe(false);
    spotAdjust.setPos([-108.4, 33.4]);
    expect(adjustChanged()).toBe(true);
    const ask = vi.fn();
    expect(mapTapClosesSpot(ref(null), ask)).toBe(true);
    expect(ask).toHaveBeenCalled();
    expect(spotAdjust.editing?.lat).toBe(33.4);
  });
  test('an unlinked camera moved near a server camera (admin): pointed out, linking stays on the spot page', async () => {
    const cam = spot({ icon: 'camera', name: 'Creek camera', lat: 33.31, lon: -108.45 });
    db.rows.set('wp1', cam);
    forecastServer.pairing = { url: URL_, token: 'k', role: 'admin', pairedAt: 0, checkedAt: 0 } as never;
    props.list = [{ property_id: 1, name: 'Demo tract', cameras: [{ camera: 'cam-a', name: 'Creek cam', lat: 33.3, lon: -108.45, facing: 60, fov: null }] }];
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const w = mount(SpotCard, { props: { spot: cam } });
    await w.get('[data-test="spot-move"]').trigger('click');
    spotAdjust.setPos([-108.45, 33.30005]);
    await w.vm.$nextTick();
    await w.get('[data-test="move-save"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="quick-note"]').text()).toMatch(/"Creek cam" on your server is \d+ ft away: link it from Edit\./);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe('<MoveHandle>', () => {
  test('a crosshair on the spot, the knob a stem below; dragging the knob emits new places, never reaching the map', async () => {
    const MoveHandle = (await import('../../src/components/MoveHandle.vue')).default;
    const container = document.createElement('div');
    Object.defineProperties(container, { clientWidth: { value: 360 }, clientHeight: { value: 600 } });
    const fake = {
      getContainer: () => container,
      project: ([lon, lat]: [number, number]) => ({ x: 180 + (lon + 108.45) * 1e5, y: 200 - (lat - 33.3) * 1e5 }),
      getZoom: () => 18,
      getBearing: () => 0,
      on: vi.fn(),
      off: vi.fn(),
    };
    const parent = document.createElement('div');
    const mapGotIt = vi.fn();
    parent.addEventListener('pointerdown', mapGotIt);
    parent.addEventListener('pointermove', mapGotIt);
    document.body.appendChild(parent);
    const w = mount(MoveHandle, { props: { map: fake as never, lngLat: [-108.45, 33.3], label: 'moved 12 ft' }, attachTo: parent });
    const knob = w.get('[data-test="move-knob"]');
    expect((knob.element as HTMLElement).style.top).toBe('276px'); // 200 + 76
    expect(w.attributes('data-side')).toBe('below');
    expect(w.get('[data-test="move-chip"]').text()).toBe('moved 12 ft');
    const pe = (type: string, x: number, y: number) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clientX: x, clientY: y, pointerId: 7 });
    knob.element.dispatchEvent(pe('pointerdown', 180, 276));
    knob.element.dispatchEvent(pe('pointermove', 200, 276));
    expect(w.emitted('start')).toHaveLength(1);
    const [[c]] = w.emitted('move') as [[number, number]][];
    expect(c[0]).toBeGreaterThan(-108.45);
    expect(c[1]).toBeCloseTo(33.3, 6);
    expect(mapGotIt).not.toHaveBeenCalled();
    w.unmount();
    parent.remove();
  });
});

describe('quick edit on a 320 x 568 phone', () => {
  test('Move shares the name row; Cancel, All details and Save stay in the foot, outside the scrolling panel', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-edit"]').trigger('click');
    expect(w.get('.name-row').find('[data-test="panel-move"]').exists()).toBe(true);
    const panel = w.get('[data-test="spot-adjust-panel"]');
    const foot = w.get('.quick-acts');
    for (const t of ['quick-cancel', 'quick-details', 'quick-save']) {
      expect(foot.find(`[data-test="${t}"]`).exists()).toBe(true);
      expect(panel.find(`[data-test="${t}"]`).exists()).toBe(false);
    }
    expect(w.find('[data-test="quick-moved"]').exists()).toBe(false); // only once it has moved
  });
});

import * as location from '../../src/lib/platform/location';
import { confirmDialog } from '../../src/composables/dialogs';

describe('move to a fresh GPS reading', () => {
  afterEach(() => vi.restoreAllMocks());
  const fix = () => ({ lat: 35, lon: -84, accuracy: 8, time: Date.now(), heading: null, speed: null, altitude: null });
  async function move(reading: ReturnType<typeof fix> | null, allowed = true, confirm = true) {
    db.rows.set('wp1', spot());
    vi.spyOn(location, 'ensureLocationPermission').mockResolvedValue(allowed);
    vi.spyOn(location, 'currentFix').mockResolvedValue(reading);
    vi.mocked(confirmDialog).mockResolvedValue(confirm);
    const w = mount(SpotCard, { props: { spot: spot() } });
    await w.get('[data-test="spot-move"]').trigger('click');
    await w.get('[data-test="move-gps"]').trigger('click');
    await flushPromises();
    return w;
  }
  test('confirmed GPS move keeps the same record and metadata on Save', async () => {
    const w = await move(fix());
    expect(location.currentFix).toHaveBeenCalledWith(true);
    expect(db.updated).toHaveLength(0);
    await w.get('[data-test="move-save"]').trigger('click');
    await flushPromises();
    expect(db.updated).toEqual([{ ...(db.rows.get('wp1') as Waypoint), id: 'wp1', lat: 35, lon: -84, notes: 'keep me', facing: 300 }]);
    expect(db.rows.size).toBe(1);
  });
  test.each(['denied', 'missing', 'old', 'poor', 'invalid', 'cancel'])('%s leaves the spot unchanged', async kind => {
    const reading = fix();
    if (kind === 'old') reading.time -= 60000;
    if (kind === 'poor') reading.accuracy = 80;
    if (kind === 'invalid') reading.lat = NaN;
    await move(kind === 'missing' ? null : reading, kind !== 'denied', kind !== 'cancel');
    expect(adjustChanged()).toBe(false);
    expect(db.updated).toHaveLength(0);
  });
});
