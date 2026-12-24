import { readFileSync } from 'node:fs';
/** The selected spot on the map: cone filtering, select / switch / close, marker taps, stacked spots, Android back. */
import { ref } from 'vue';

vi.mock('@ionic/vue', () => ({ useBackButton: vi.fn(() => ({ unregister: vi.fn() })) }));

import { useBackButton } from '@ionic/vue';
import { mapTapClosesSpot, SPOT_BACK_PRIORITY, spotBackHandler, spotsNearPoint, stackedSpots, STACK_PX, tapSpot, useSpotBack } from '../../src/composables/spotSelection';
import { mapBus } from '../../src/lib/mapBus';
import { draftWaypoint } from '../../src/lib/markups';
import { facingGeoJSON } from '../../src/map/layers';
import { setMarkerSelected, waypointElement } from '../../src/map/markers';

const LON = -108.45;
const LAT = 33.3;
const spot = (id: string, icon: string, dLat = 0, facing: number | null = 90) => ({ ...draftWaypoint(LON, LAT + dLat, icon, id), id, facing });
// three spots a few meters apart, all facing somewhere
const CLUSTER = [spot('cam1', 'camera'), spot('cam2', 'camera', 0.00003, 180), spot('feeder', 'feeder', 0.00005, 270)];

beforeEach(() => mapBus.reset());

describe('cones: selected only, else all', () => {
  test('no selection: every spot with a facing gets a cone and a center line', () => {
    const fc = facingGeoJSON(CLUSTER);
    expect(fc.features).toHaveLength(6);
  });
  test('a spot selected: its cone and center line only', () => {
    const fc = facingGeoJSON(CLUSTER, 'cam2');
    expect(fc.features).toHaveLength(2);
    expect(fc.features.map((f) => f.properties!.facing)).toEqual([180, 180]);
  });
  test('selected spot with no facing: no cones at all (the others stay hidden)', () => {
    const fc = facingGeoJSON([...CLUSTER, spot('pin', 'pin', 0, null)], 'pin');
    expect(fc.features).toHaveLength(0);
  });
  test('selected id not in the list (deleted): every cone again', () => {
    expect(facingGeoJSON(CLUSTER, 'gone').features).toHaveLength(6);
  });
});

describe('selection: set, switch, close', () => {
  test('"Show on map" selects the spot; another fly request clears it', () => {
    mapBus.flyTo({ center: [LON, LAT], zoom: 16, spotId: 'cam1' });
    expect(mapBus.selectedSpot).toBe('cam1');
    mapBus.flyTo({ bbox: [0, 0, 1, 1] });
    expect(mapBus.selectedSpot).toBeNull();
  });
  test('selecting a spot clears a parcel selection and the search pin (one card at a time)', () => {
    mapBus.select('tn:1');
    mapBus.setSearchPin({ coord: [LON, LAT], label: 'x' });
    mapBus.selectSpot('cam1');
    expect(mapBus.selectedKey).toBeNull();
    expect(mapBus.searchPin).toBeNull();
  });
  test('switching and closing', () => {
    mapBus.selectSpot('cam1');
    mapBus.selectSpot('feeder');
    expect(mapBus.selectedSpot).toBe('feeder');
    mapBus.selectSpot(null);
    expect(mapBus.selectedSpot).toBeNull();
  });
  test('a new search pin ends the selection', () => {
    mapBus.selectSpot('cam1');
    mapBus.setSearchPin({ coord: [LON, LAT], label: 'x' });
    expect(mapBus.selectedSpot).toBeNull();
  });
  test('the mode (measure) and nav target leave the selection alone', () => {
    mapBus.selectSpot('cam1');
    mapBus.setMode('measure');
    mapBus.setMode('browse');
    mapBus.setNavTarget({ id: 'cam1', name: 'c', coord: [LON, LAT], mode: 'walk' });
    expect(mapBus.selectedSpot).toBe('cam1');
  });
});

describe('marker taps', () => {
  test('a tap selects; a tap on another switches; a tap on the selected one changes nothing', () => {
    tapSpot('cam1');
    expect(mapBus.selectedSpot).toBe('cam1');
    tapSpot('cam2');
    expect(mapBus.selectedSpot).toBe('cam2');
    tapSpot('cam2');
    expect(mapBus.selectedSpot).toBe('cam2');
  });
  test('a tap on empty map closes the selection (and is used up: no parcel); the next tap is normal', () => {
    mapBus.selectSpot('cam1');
    expect(mapTapClosesSpot()).toBe(true);
    expect(mapBus.selectedSpot).toBeNull();
    expect(mapTapClosesSpot()).toBe(false);
  });
  test('a tap on empty map closes the chooser first, keeping the selection', () => {
    const choosing = ref<unknown[] | null>([1, 2]);
    mapBus.selectSpot('cam1');
    expect(mapTapClosesSpot(choosing)).toBe(true);
    expect(choosing.value).toBeNull();
    expect(mapBus.selectedSpot).toBe('cam1');
    expect(mapTapClosesSpot(choosing)).toBe(true);
    expect(mapBus.selectedSpot).toBeNull();
    expect(mapTapClosesSpot(choosing)).toBe(false);
  });
  test('the highlight: class, aria-pressed and drawn above the others', () => {
    const el = waypointElement(CLUSTER[0], () => {});
    setMarkerSelected(el, true);
    expect(el.classList.contains('selected')).toBe(true);
    expect(el.getAttribute('aria-pressed')).toBe('true');
    expect(el.style.zIndex).toBe('2');
    setMarkerSelected(el, false);
    expect(el.classList.contains('selected')).toBe(false);
    expect(el.style.zIndex).toBe('');
  });
});

describe('stacked spots ("Which spot?")', () => {
  // a fake projection: 1 px per meter-ish (1e-5 deg = 1 px)
  const project = (c: [number, number]): [number, number] => [(c[0] - LON) / 1e-5, -(c[1] - LAT) / 1e-5];
  test('markers within the hit area come back, tapped first then nearest', () => {
    const far = spot('stand', 'stand', 0.001);
    const out = stackedSpots(CLUSTER[2], [...CLUSTER, far], project);
    expect(out.map((s) => s.id)).toEqual(['feeder', 'cam2', 'cam1']);
  });
  test('a lone marker: just itself (no chooser)', () => {
    const far = spot('stand', 'stand', 0.001);
    expect(stackedSpots(far, [...CLUSTER, far], project).map((s) => s.id)).toEqual(['stand']);
  });
  test('the hit radius', () => {
    const edge = spot('edge', 'pin', (STACK_PX + 1) * 1e-5);
    expect(stackedSpots(CLUSTER[0], [CLUSTER[0], edge], project)).toHaveLength(1);
  });
});

describe('Android back', () => {
  test('registered above the router, below the photo viewer', () => {
    useSpotBack(() => true);
    expect(useBackButton).toHaveBeenCalledWith(SPOT_BACK_PRIORITY, expect.any(Function));
    expect(SPOT_BACK_PRIORITY).toBeGreaterThan(0);
    expect(SPOT_BACK_PRIORITY).toBeLessThan(200);
  });
  test('closes the chooser first, then the selection, then goes back as usual', () => {
    const next = vi.fn();
    const choosing = ref<unknown[] | null>([1, 2]);
    const h = spotBackHandler(() => true, choosing);
    mapBus.selectSpot('cam1');
    h(next);
    expect(choosing.value).toBeNull();
    expect(mapBus.selectedSpot).toBe('cam1');
    h(next);
    expect(mapBus.selectedSpot).toBeNull();
    expect(next).not.toHaveBeenCalled();
    h(next);
    expect(next).toHaveBeenCalledTimes(1);
  });
  test('on another page the selection is left alone: back goes back', () => {
    const next = vi.fn();
    mapBus.selectSpot('cam1');
    spotBackHandler(() => false)(next);
    expect(mapBus.selectedSpot).toBe('cam1');
    expect(next).toHaveBeenCalled();
  });
});

describe('Android back: the map\'s other overlays, one per press (A27)', () => {
  const steps = (nav = false) => {
    const s = {
      nav,
      navigating: () => s.nav,
      endMeasure: vi.fn(() => mapBus.setMode('browse')),
      endArea: vi.fn(() => mapBus.setMode('browse')),
      endNav: vi.fn(() => (s.nav = false)),
    };
    return s;
  };
  test('closes the land card', () => {
    const next = vi.fn();
    mapBus.select('parcel:1');
    spotBackHandler(() => true, ref(null), steps())(next);
    expect(mapBus.selectedKey).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });
  test('removes the search pin (and its card)', () => {
    const next = vi.fn();
    mapBus.setSearchPin({ coord: [LON, LAT], label: 'Gila' });
    spotBackHandler(() => true, ref(null), steps())(next);
    expect(mapBus.searchPin).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });
  test('the spot first, then the land card, then the search pin, then the usual back', () => {
    const next = vi.fn();
    const h = spotBackHandler(() => true, ref(null), steps());
    mapBus.setSearchPin({ coord: [LON, LAT], label: 'Gila' });
    mapBus.select('parcel:1');
    mapBus.selectedSpot = 'cam1';
    h(next);
    expect(mapBus.selectedSpot).toBeNull();
    expect(mapBus.selectedKey).toBe('parcel:1');
    h(next);
    expect(mapBus.selectedKey).toBeNull();
    expect(mapBus.searchPin).not.toBeNull();
    h(next);
    expect(mapBus.searchPin).toBeNull();
    expect(next).not.toHaveBeenCalled();
    h(next);
    expect(next).toHaveBeenCalledTimes(1);
  });
  test('leaves Measure (its points cleared by endMeasure)', () => {
    const next = vi.fn();
    const s = steps();
    mapBus.setMode('measure');
    spotBackHandler(() => true, ref(null), s)(next);
    expect(s.endMeasure).toHaveBeenCalledTimes(1);
    expect(mapBus.mode).toBe('browse');
    expect(next).not.toHaveBeenCalled();
  });
  test('leaves the offline-area picker', () => {
    const next = vi.fn();
    const s = steps();
    mapBus.setMode('selectArea');
    spotBackHandler(() => true, ref(null), s)(next);
    expect(s.endArea).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });
  test('stops navigating (through its confirm); a hidden land card under navigation is left alone', () => {
    const next = vi.fn();
    const s = steps(true);
    mapBus.select('parcel:1');
    spotBackHandler(() => true, ref(null), s)(next);
    expect(s.endNav).toHaveBeenCalledTimes(1);
    expect(mapBus.selectedKey).toBe('parcel:1');
    expect(next).not.toHaveBeenCalled();
  });
  test('on another page none of it is touched', () => {
    const next = vi.fn();
    const s = steps();
    mapBus.select('parcel:1');
    mapBus.setMode('measure');
    spotBackHandler(() => false, ref(null), s)(next);
    expect(mapBus.selectedKey).toBe('parcel:1');
    expect(s.endMeasure).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });
  test('MapPage hands its overlays to the back handler', () => {
    const page = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(page).toMatch(/useSpotBack\(\(\) => mapShowing\.value, choosing, \{[\s\S]*endMeasure: \(\) => endMeasure\(\)[\s\S]*endArea:[\s\S]*endNav:/);
  });
});

describe('focus zoom: the selected cone shows past its marker', () => {
  test('a camera (30 m cone) needs a closer zoom than a stand (100 m); no facing: no zoom asked', async () => {
    const { focusZoom } = await import('../../src/lib/facing');
    const cam = focusZoom(spot('c', 'camera'))!;
    const stand = focusZoom(spot('s', 'stand'))!;
    expect(cam).toBeGreaterThan(stand);
    expect(cam).toBeLessThanOrEqual(19);
    // about 110 px of cone on screen at that zoom (MapLibre: 78271.517 m/px at zoom 0 at the equator)
    const mPerPx = (78271.517 * Math.cos((LAT * Math.PI) / 180)) / 2 ** cam;
    expect(30 / mPerPx).toBeCloseTo(110, 0);
    expect(focusZoom(spot('p', 'pin', 0, null))).toBeNull();
  });
});

describe('spotsNearPoint (a tap on land right by a spot: "Which one?")', () => {
  const at = (id: string, x: number) => ({ id, lon: x, lat: 0 });
  const project = (c: [number, number]): [number, number] => [c[0], c[1]];
  test('the spots within STACK_PX of the tap, nearest first', () => {
    expect(spotsNearPoint([0, 0], [at('far', 40), at('b', 20), at('a', 5)], project).map((s) => s.id)).toEqual(['a', 'b']);
    expect(spotsNearPoint([0, 0], [at('far', STACK_PX)], project)).toEqual([]);
  });
});

test('the map: a tap where land overlaps (or by a spot) asks "Which one?" instead of opening the parcel', () => {
  const page = readFileSync('src/views/MapPage.vue', 'utf8');
  expect(page).toMatch(/if \(keys\.length > 1 \|\| \(keys\.length && near\.length\)\) \{\n\s+void chooseAt\(keys, near, at\);/);
  expect(page).toMatch(/choosing\.value = \[\.\.\.lands, \.\.\.near\]/);
  expect(page).toMatch(/if \(isLandChoice\(w\)\) \{\n\s+mapBus\.select\(w\.key, w\.at\);/);
});
