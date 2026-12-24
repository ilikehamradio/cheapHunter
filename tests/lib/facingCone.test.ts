/** A spot's field-of-view cone on the map: its angle is the field of view, with a center line along the facing. */
import { bearingDeg, distanceM } from '../../src/lib/geo';
import { coneLength, defaultFov, effectiveFov, facingCone, facingSummary, normalizeFov, previewConeLength, previewZoom } from '../../src/lib/facing';
import { draftWaypoint } from '../../src/lib/markups';
import { CONE_CASING, facingGeoJSON, facingLayers, FOCUS_CONE } from '../../src/map/layers';
import { waypointElement } from '../../src/map/markers';
import { BASEMAPS, sharpZoom } from '../../src/lib/basemaps';

const LON = -108.45;
const LAT = 33.3;

test('field of view: whole degrees 1-360, else the type default (camera 50, stand and blind 100, others 60)', () => {
  expect(normalizeFov(50)).toBe(50);
  expect(normalizeFov(360)).toBe(360);
  for (const bad of [0, 361, -5, 'wide', null, undefined, '']) expect(normalizeFov(bad)).toBeNull();
  expect(defaultFov('camera')).toBe(50);
  expect(defaultFov('stand')).toBe(100);
  expect(defaultFov('blind')).toBe(100);
  expect(defaultFov('water')).toBe(60);
  expect(effectiveFov('camera', null)).toBe(50);
  expect(effectiveFov('camera', 75)).toBe(75);
  expect(coneLength('camera')).toBe(30);
  expect(coneLength('blind')).toBe(100);
  expect(facingSummary('camera', 45, null)).toBe('NE · 45° · 50° view');
  expect(facingSummary('camera', null, 70)).toBe('');
});

test('the cone spans the field of view around the facing, at the type length, with a center line', () => {
  const [cone, axis] = facingCone({ lon: LON, lat: LAT, facing: 90, fov: null, icon: 'camera', color: '#123456' });
  expect(cone.properties).toMatchObject({ kind: 'cone', facing: 90, fov: 50, color: '#123456' });
  const ring = (cone.geometry as GeoJSON.Polygon).coordinates[0] as [number, number][];
  expect(ring[0]).toEqual([LON, LAT]);
  expect(ring.at(-1)).toEqual([LON, LAT]);
  const edges = [ring[1], ring.at(-2)!].map((p) => bearingDeg([LON, LAT], p));
  expect(edges[0]).toBeCloseTo(65, 0);
  expect(edges[1]).toBeCloseTo(115, 0);
  expect(distanceM([LON, LAT], ring[1])).toBeCloseTo(30, 0);
  const line = (axis.geometry as GeoJSON.LineString).coordinates as [number, number][];
  expect(axis.properties).toMatchObject({ kind: 'axis' });
  expect(bearingDeg(line[0] as [number, number], line[1] as [number, number])).toBeCloseTo(90, 0);

  const blind = facingCone({ lon: LON, lat: LAT, facing: 0, fov: 120, icon: 'blind' });
  const r2 = (blind[0].geometry as GeoJSON.Polygon).coordinates[0] as [number, number][];
  expect(distanceM([LON, LAT], r2[1])).toBeCloseTo(100, 0);
  expect(bearingDeg([LON, LAT], r2[1])).toBeCloseTo(300, 0);
});

test('no facing: no cone; the map collection has cones only for spots with a facing', () => {
  expect(facingCone({ lon: LON, lat: LAT, facing: null, icon: 'stand' })).toEqual([]);
  const fc = facingGeoJSON([
    { ...draftWaypoint(LON, LAT, 'stand', 'A'), facing: 10 },
    draftWaypoint(LON, LAT, 'blind', 'B'),
  ]);
  expect(fc.features.map((f) => f.properties!.kind)).toEqual(['cone', 'axis']);
});

test('layers: a filled cone, its edge, and a cased center line', () => {
  const ids = facingLayers('mini', 'mini').map((l) => l.id);
  expect(ids).toEqual(['mini-fill', 'mini-edge-casing', 'mini-edge', 'mini-axis-casing', 'mini-axis']);
});

test('the marker says which way it faces', () => {
  const el = waypointElement({ ...draftWaypoint(LON, LAT, 'camera', 'Test cam'), facing: 90 }, () => {});
  expect(el.getAttribute('aria-label')).toContain('facing E · 90°');
});

test('editor preview zoom stops at the basemap sharpest zoom, so tiles never blur', () => {
  for (const b of BASEMAPS) expect(sharpZoom(b.id)).toBe(b.maxzoom - 1);
  expect(sharpZoom('nope')).toBe(BASEMAPS[0].maxzoom - 1);
  const max = sharpZoom('topo');
  // A 30 m camera cone and a 100 m blind cone would both want a zoom past the sharp level: both are capped.
  expect(previewZoom(coneLength('camera'), LAT, max)).toBe(max);
  expect(previewZoom(coneLength('blind'), LAT, max)).toBe(max);
  // A long cone fits below the cap: about 70 px long.
  const z = previewZoom(2000, LAT, max);
  expect(z).toBeLessThan(max);
  const mPerPx = (78271.517 * Math.cos((LAT * Math.PI) / 180)) / 2 ** z;
  expect(2000 / mPerPx).toBeCloseTo(70, 5);
});

test('editor preview keeps a short cone visible at the capped zoom, and long cones at their real length', () => {
  const max = sharpZoom('topo');
  const mPerPx = (78271.517 * Math.cos((LAT * Math.PI) / 180)) / 2 ** max;
  expect(previewConeLength(coneLength('camera'), LAT, max)).toBeCloseTo(45 * mPerPx, 6);
  expect(previewConeLength(coneLength('blind'), LAT, max)).toBe(coneLength('blind'));
});

test('contrast: the selected cone is marked focus (safety yellow); every edge and center line has a dark casing', () => {
  const a = { ...draftWaypoint(LON, LAT, 'stand', 'A'), id: 'a', facing: 10 };
  const b = { ...draftWaypoint(LON, LAT, 'camera', 'B'), id: 'b', facing: 200 };
  expect(facingGeoJSON([a, b]).features.every((f) => !f.properties!.focus)).toBe(true);
  const sel = facingGeoJSON([a, b], 'b').features;
  expect(sel.map((f) => f.properties!.focus)).toEqual([true, true]);
  const ls = facingLayers();
  const casing = ls.filter((l) => l.id.endsWith('-casing'));
  expect(casing.map((l) => l.id)).toEqual(['facing-edge-casing', 'facing-axis-casing']);
  for (const l of casing) expect((l.paint as Record<string, unknown>)['line-color']).toBe(CONE_CASING);
  expect(JSON.stringify(ls)).toContain(FOCUS_CONE);
  // the mini map draws its one cone in the focus style
  expect(JSON.stringify(facingLayers('mini', 'mini', true)[0].paint)).toContain('"literal",true');
});
