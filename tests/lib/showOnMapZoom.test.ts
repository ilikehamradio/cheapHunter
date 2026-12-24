/**
 * "Show on map" and a selected spot fly in no closer than the basemap has detail for (one level of enlarged tiles at
 * most), and the selected cone is drawn long enough on screen to show past the enlarged marker at that zoom.
 */
import { readFileSync } from 'node:fs';
import { BASEMAPS, capFocusZoom, FOCUS_OVERZOOM, focusMaxZoom, sharpZoom } from '../../src/lib/basemaps';
import { coneLength, focusZoom } from '../../src/lib/facing';
import { distanceM } from '../../src/lib/geo';
import { draftWaypoint } from '../../src/lib/markups';
import { facingGeoJSON, FOCUS_CONE_MIN_PX } from '../../src/map/layers';

const LON = -108.45;
const LAT = 33.3;
const mPerPx = (lat: number, zoom: number) => (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
/** The selected cone's center line, in screen pixels at `zoom`. */
function axisPx(fc: GeoJSON.FeatureCollection, zoom: number) {
  const axis = fc.features.find((f) => f.properties!.kind === 'axis')!.geometry as GeoJSON.LineString;
  const [a, b] = axis.coordinates as [number, number][];
  return distanceM(a, b) / mPerPx(LAT, zoom);
}

test('every basemap: the fly-to cap is one level past its sharpest zoom, inside its tiles (USGS stops at level 16)', () => {
  expect(FOCUS_OVERZOOM).toBe(1);
  for (const b of BASEMAPS) {
    expect(b.maxzoom).toBe(16);
    expect(focusMaxZoom(b.id)).toBe(sharpZoom(b.id) + 1);
    expect(focusMaxZoom(b.id)).toBe(16);
  }
});

test('Show on map: the Spots list (16), the spot page (17) and a fit-to-area (17) never fly past the cap', () => {
  for (const b of BASEMAPS) {
    expect(capFocusZoom(16, b.id)).toBe(16);
    expect(capFocusZoom(17, b.id)).toBe(16);
    expect(capFocusZoom(19, b.id)).toBe(16);
    // a wide view asked for stays as it is
    expect(capFocusZoom(12, b.id)).toBe(12);
  }
});

test('the cap only stops zooming in: a shared location never zooms you out when you are closer', () => {
  // incomingLocation asks for max(current, 16): at z18 you stay at 18
  expect(capFocusZoom(Math.max(18, 16), 'topo', 18)).toBe(18);
  // from far out it zooms in only to the cap
  expect(capFocusZoom(Math.max(12, 16), 'topo', 12)).toBe(16);
  expect(capFocusZoom(17.9, 'topo', 14)).toBe(16);
  // closer than the cap already: no further in than where you are
  expect(capFocusZoom(19, 'topo', 17)).toBe(17);
  // a wider view asked for is still given
  expect(capFocusZoom(15, 'topo', 18)).toBe(15);
});

test('a selected camera would need about z17.9 to show its 30 m cone 110 px long: capped at the basemap', () => {
  const cam = { ...draftWaypoint(LON, LAT, 'camera', 'Cam'), facing: 90 };
  expect(focusZoom(cam)!).toBeGreaterThan(17.5);
  expect(focusZoom(cam, 110, focusMaxZoom('topo'))).toBe(16);
  // a long cone (no cap needed) is untouched
  expect(focusZoom({ ...cam, icon: 'stand' }, 110, focusMaxZoom('topo'))!).toBeLessThanOrEqual(16.2);
});

test('the selected cone reaches at least FOCUS_CONE_MIN_PX at the capped zoom, past the enlarged marker', () => {
  const cam = { ...draftWaypoint(LON, LAT, 'camera', 'Cam'), id: 'cam', facing: 90 };
  const z = focusMaxZoom('topo');
  // its real 30 m would be only about 30 px at z16
  expect(coneLength('camera') / mPerPx(LAT, z)).toBeLessThan(35);
  expect(FOCUS_CONE_MIN_PX).toBeGreaterThanOrEqual(50);
  expect(axisPx(facingGeoJSON([cam], 'cam', z), z)).toBeCloseTo(FOCUS_CONE_MIN_PX, 0);
  // zoomed right in (moving a spot, z19), it's the real length again
  expect(distanceM(...(facingGeoJSON([cam], 'cam', 19).features[1].geometry as GeoJSON.LineString).coordinates as [[number, number], [number, number]])).toBeCloseTo(30, 0);
  // a stand's 100 m cone is already long enough: real length
  const stand = { ...cam, id: 'st', icon: 'stand' };
  expect(axisPx(facingGeoJSON([stand], 'st', z), z)).toBeCloseTo(100 / mPerPx(LAT, z), 0);
});

test('unselected cones stay at their real ground length whatever the zoom', () => {
  const cam = { ...draftWaypoint(LON, LAT, 'camera', 'Cam'), id: 'cam', facing: 90 };
  const other = { ...cam, id: 'b', facing: 200 };
  const fc = facingGeoJSON([cam, other], null, 14);
  for (const f of fc.features.filter((x) => x.properties!.kind === 'axis')) {
    const [a, b] = (f.geometry as GeoJSON.LineString).coordinates as [number, number][];
    expect(distanceM(a, b)).toBeCloseTo(30, 0);
  }
});

test('the main map caps every fly-to and the focus zoom at the basemap, and passes its zoom to the cones', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  expect(src).toMatch(/fitBounds\([^;]*maxZoom: capFocusZoom\(17, settings\.basemap, m\.getZoom\(\)\)/);
  expect(src).toMatch(/const zoom = capFocusZoom\(Math\.max\(t\.zoom[^;]*settings\.basemap, m\.getZoom\(\)\);/);
  expect(src).toContain('focusZoom(w, 110, focusMaxZoom(settings.basemap))');
  expect(src).not.toMatch(/[^.]focusZoom\(w\)/);
  expect(src).toContain('facingGeoJSON(previewSpots(waypoints.value), selectedSpot.value?.id, m.getZoom())');
});
