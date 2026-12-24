/**
 * The map's scent cone starts at the selected spot (the reported bug: with "Blind" selected and the Scent cone button
 * on, the label showed "Wind W 10 mph · scent → E" but no cone was drawn from the Blind: it was drawn from the GPS
 * position, off screen). Demo data only: the Gila, New Mexico demo location.
 */
import { readFileSync } from 'node:fs';
import { bearingDeg, distanceM } from '../../src/lib/geo';
import { draftWaypoint } from '../../src/lib/markups';
import { scentOrigin, windCell } from '../../src/lib/scentCone';
import { scentConePolygon } from '../../src/map/layers';

const BLIND = { ...draftWaypoint(-108.45, 33.3, 'blind', 'Blind'), facing: 206, fov: 37 };
const BLIND_AT: [number, number] = [BLIND.lon, BLIND.lat];
/** You: about 1.7 km away, off the screen. */
const ME: [number, number] = [-108.462, 33.312];
const CENTER: [number, number] = [-108.451, 33.301];
const W_10_MPH = { windFromDeg: 270, windMph: 10 };

describe('scentOrigin', () => {
  test('the Scent cone button with a spot selected: from the spot, not from you or the map center', () => {
    expect(scentOrigin({ origin: 'user' }, BLIND_AT, ME, CENTER)).toEqual(BLIND_AT);
    expect(scentOrigin({ origin: 'user' }, BLIND_AT, null, CENTER)).toEqual(BLIND_AT);
  });
  test('no spot selected: from you (as you walk), else from the map center it was turned on at', () => {
    expect(scentOrigin({ origin: 'user' }, null, ME, CENTER)).toEqual(ME);
    expect(scentOrigin({ origin: 'user' }, null, null, CENTER)).toEqual(CENTER);
    expect(scentOrigin({ origin: 'user' }, null, null, null)).toBeNull();
  });
  test('"Show scent cone from here" (a spot page): from that spot; another spot picked on the map then wins', () => {
    const stand: [number, number] = [-108.448, 33.302];
    expect(scentOrigin({ origin: stand }, null, ME, CENTER)).toEqual(stand);
    expect(scentOrigin({ origin: stand }, BLIND_AT, ME, CENTER)).toEqual(BLIND_AT);
  });
  test('cone off: nothing', () => {
    expect(scentOrigin(null, BLIND_AT, ME, CENTER)).toBeNull();
  });
});

test('the reported scene: Blind (Ground Blind, facing SSW 206°), wind W 10 mph: the cone spreads east from the Blind', () => {
  const origin = scentOrigin({ origin: 'user' }, BLIND_AT, ME, CENTER)!;
  const cone = scentConePolygon(origin, W_10_MPH.windFromDeg, 150, W_10_MPH.windMph);
  const ring = (cone.geometry as GeoJSON.Polygon).coordinates[0] as [number, number][];
  // it starts and ends at the Blind
  expect(ring[0]).toEqual(BLIND_AT);
  expect(ring.at(-1)).toEqual(BLIND_AT);
  // every far point is east of it (scent → E), 150 m out, within 15° either side at 10 mph
  for (const p of ring.slice(1, -1)) {
    expect(distanceM(BLIND_AT, p)).toBeCloseTo(150, 0);
    expect(Math.abs(bearingDeg(BLIND_AT, p) - 90)).toBeLessThanOrEqual(15.01);
  }
  // nowhere near you
  expect(Math.min(...ring.map((p) => distanceM(ME, p)))).toBeGreaterThan(1000);
});

test('windCell: the forecast cache cell (a tenth of a degree), so walking around does not look the wind up again', () => {
  expect(windCell(BLIND_AT)).toBe('33.3,-108.5');
  expect(windCell([-108.4501, 33.3004])).toBe(windCell(BLIND_AT));
  expect(windCell(ME)).toBe('33.3,-108.5');
  expect(windCell([-108.3, 33.5])).not.toBe(windCell(BLIND_AT));
});

describe('MapPage wiring', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  test('the cone is drawn from scentOrigin, given the selected spot (where it is while being moved)', () => {
    expect(src).toMatch(/const coneOrigin = computed\(\(\) => \{\s*const sel = selectedSpot\.value \? previewSpots\(\[selectedSpot\.value\]\)\[0\] : null;\s*return scentOrigin\(mapBus\.scentCone, sel \? \[sel\.lon, sel\.lat\] : null, me\.value\?\.coord \?\? null, coneCenter\.value\);/);
    expect(src).toContain('scentConePolygon(coneOrigin.value,');
  });
  test('the wind is looked up again when the cone moves to another weather cell, and the button still asks for "user"', () => {
    expect(src).toMatch(/watch\(\s*\[\(\) => mapBus\.scentCone, \(\) => \(coneOrigin\.value \? windCell\(coneOrigin\.value\) : null\)\]/);
    expect(src).toContain("mapBus.setScentCone(mapBus.scentCone ? null : { origin: 'user' })");
    // the old snapshot of your position (or the map center) at the moment the button was tapped is gone
    expect(src).not.toMatch(/cone\.origin === 'user' \? \(me\.value\?\.coord \?\? mapBus\.center\)/);
  });
});
