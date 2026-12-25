/**
 * The map's scent cone starts at the selected spot (the reported bug: with "Blind" selected and the Scent cone button
 * on, the label showed "Wind W 10 mph · scent → E" but no cone was drawn from the Blind: it was drawn from the GPS
 * position, off screen). Demo data only: the Gila, New Mexico demo location.
 */
import { readFileSync } from 'node:fs';
import { bearingDeg, distanceM } from '../../src/lib/geo';
import { draftWaypoint } from '../../src/lib/markups';
import { CONE_MAX_ZOOM_OUT, CONE_START_ROOM, coneView, onScreen, scentFrom, scentOrigin, windCell, type ScreenArea } from '../../src/lib/scentCone';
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

describe('scentFrom (the wind label says where the cone starts)', () => {
  test('a selected spot, by name; else the spot it was asked from; else you; else the map center', () => {
    expect(scentFrom({ origin: 'user' }, 'Blind', true)).toBe('From: Blind');
    expect(scentFrom({ origin: BLIND_AT, name: 'Ridge stand' }, null, true)).toBe('From: Ridge stand');
    expect(scentFrom({ origin: BLIND_AT, name: 'Ridge stand' }, 'Blind', true)).toBe('From: Blind');
    expect(scentFrom({ origin: 'user' }, null, true)).toBe('From: you');
    expect(scentFrom({ origin: 'user' }, null, false)).toBe('From: map center');
  });
  test('it follows scentOrigin: the same start in every case', () => {
    const cases: [Parameters<typeof scentOrigin>[0], [number, number] | null, string | null, [number, number] | null][] = [
      [{ origin: 'user' }, BLIND_AT, 'Blind', ME],
      [{ origin: 'user' }, null, null, ME],
      [{ origin: 'user' }, null, null, null],
      [{ origin: CENTER, name: 'Stand' }, null, null, ME],
    ];
    for (const [cone, sel, name, me] of cases) {
      const o = scentOrigin(cone, sel, me, CENTER);
      const from = scentFrom(cone, name, !!me)!;
      if (o === sel) expect(from).toBe(`From: ${name}`);
      else if (o === me) expect(from).toBe('From: you');
      else if (cone!.origin === 'user') expect(from).toBe('From: map center');
      else expect(from).toBe('From: Stand');
    }
  });
  test('a blank name, or a place asked without one: "your spot"; cone off: nothing', () => {
    expect(scentFrom({ origin: 'user' }, '  ', true)).toBe('From: your spot');
    expect(scentFrom({ origin: BLIND_AT }, null, true)).toBe('From: your spot');
    expect(scentFrom(null, 'Blind', true)).toBeNull();
  });
});

describe('coneView (the cone is brought into the clear map, not off screen or under the buttons)', () => {
  // a 360 x 800 phone: pills to y 200, map buttons from x 290, the card from y 520
  const AREA: ScreenArea = { left: 0, top: 200, right: 290, bottom: 520 };
  const at = (x: number, y: number) => (pts: [number, number][]) => pts.map(([dx, dy]): [number, number] => [x + dx, y + dy]);
  /** A cone pointing east, 150 px long and 80 px wide, around its start. */
  const EAST: [number, number][] = [[150, -40], [150, 0], [150, 40]];
  const inArea = (p: [number, number]) => p[0] >= AREA.left && p[0] <= AREA.right && p[1] >= AREA.top && p[1] <= AREA.bottom;
  const after = (o: [number, number], pts: [number, number][], v: NonNullable<ReturnType<typeof coneView>>) => {
    const s = 2 ** v.zoomDelta;
    return pts.map(([x, y]): [number, number] => [v.originAt[0] + (x - o[0]) * s, v.originAt[1] + (y - o[1]) * s]);
  };
  test('already in the clear: left alone', () => {
    expect(coneView([60, 350], at(60, 350)(EAST), AREA)).toBeNull();
  });
  test('running under the map buttons on the right: moved left, same zoom, all of it clear', () => {
    const o: [number, number] = [200, 350];
    const pts = at(...o)(EAST);
    expect(pts.some(([x]) => x > AREA.right)).toBe(true);
    const v = coneView(o, pts, AREA)!;
    expect(v.zoomDelta).toBe(0);
    expect(after(o, pts, v).every(inArea)).toBe(true);
    expect(inArea(v.originAt)).toBe(true);
  });
  test('its start off screen (you far off, no spot selected): brought on screen', () => {
    const o: [number, number] = [-400, 1200];
    const v = coneView(o, at(...o)(EAST), AREA)!;
    expect(inArea(v.originAt)).toBe(true);
    expect(after(o, at(...o)(EAST), v).every(inArea)).toBe(true);
  });
  test('under the card at the bottom: moved up into the clear', () => {
    const o: [number, number] = [80, 560];
    const v = coneView(o, at(...o)(EAST), AREA)!;
    expect(after(o, at(...o)(EAST), v).every(inArea)).toBe(true);
  });
  test('too long for the clear map: zoomed out just enough, never in', () => {
    const o: [number, number] = [40, 360];
    const long: [number, number][] = [[400, -60], [400, 0], [400, 60]];
    const v = coneView(o, at(...o)(long), AREA)!;
    expect(v.zoomDelta).toBeLessThan(0);
    expect(v.zoomDelta).toBeGreaterThanOrEqual(-CONE_MAX_ZOOM_OUT);
    expect(after(o, at(...o)(long), v).every(inArea)).toBe(true);
    // small cones never zoom in
    expect(coneView([200, 350], at(200, 350)(EAST), AREA)!.zoomDelta).toBe(0);
  });
  test('far too long even zoomed out two steps: its start stays in the clear, at the edge it points away from', () => {
    const o: [number, number] = [150, 360];
    const huge: [number, number][] = [[3000, -100], [3000, 0], [3000, 100]];
    const v = coneView(o, at(...o)(huge), AREA)!;
    expect(v.zoomDelta).toBe(-CONE_MAX_ZOOM_OUT);
    expect(inArea(v.originAt)).toBe(true);
    // pointing east: starts near the left edge (room left for its pin and name), runs across
    expect(v.originAt[0]).toBeLessThan(AREA.left + CONE_START_ROOM + 20);
    expect(v.originAt[0]).toBeGreaterThanOrEqual(AREA.left + CONE_START_ROOM);
    const west = huge.map(([x, y]): [number, number] => [-x, y]);
    const w = coneView(o, at(...o)(west), AREA)!.originAt[0];
    expect(w).toBeGreaterThan(AREA.right - CONE_START_ROOM - 20);
    expect(w).toBeLessThanOrEqual(AREA.right - CONE_START_ROOM);
  });
  test('the start is never put at the very edge, where its pin and name would be cut off', () => {
    // the reported look: a cone that just fits was centered with its start (you) hugging the left edge
    const o: [number, number] = [200, 700];
    const ne: [number, number][] = [[260, -60], [200, -150], [120, -200]];
    const v = coneView(o, at(...o)(ne), AREA)!;
    expect(v.originAt[0]).toBeGreaterThanOrEqual(AREA.left + CONE_START_ROOM);
    expect(v.originAt[1]).toBeLessThanOrEqual(AREA.bottom - CONE_START_ROOM);
    expect(after(o, at(...o)(ne), v).every(inArea)).toBe(true);
  });
  test('onScreen: the start inside the clear map, or not ("tap to show" on the label)', () => {
    expect(onScreen([100, 300], AREA)).toBe(true);
    expect(onScreen([320, 300], AREA)).toBe(false); // under the map buttons
    expect(onScreen([100, 600], AREA)).toBe(false); // under the card
    expect(onScreen([-50, 300], AREA)).toBe(false); // off screen
  });
});

describe('MapPage wiring: the wind label and bringing the cone into view', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  test('the label says where the cone starts, and "tap to show" when that is out of sight', () => {
    expect(src).toContain('const coneFrom = computed(() => scentFrom(mapBus.scentCone,');
    expect(src).toMatch(/class="wind-from-name">\{\{ coneFrom \}\}<template v-if="coneHidden && !windAsOfText"> · tap to show<\/template>/);
    expect(src).toMatch(/data-test="wind-asof"><span class="wind-asof-word">Wind <\/span>as of \{\{ windAsOfAt \}\}<template v-if="coneHidden"> · tap to show<\/template>/);
  });
  test('tapping the label brings the cone into view; its own X (44 px) hides it', () => {
    expect(src).toMatch(/data-test="wind-show"[\s\S]*?@click="showCone"/);
    expect(src).toMatch(/aria-label="Hide the scent cone" data-test="wind-close" @click="mapBus.setScentCone\(null\)"/);
    expect(src).toMatch(/\.wind-close \{[^}]*width: 44px;/);
  });
  test('the cone is brought into view once per start, after any glide, and never while following you or navigating', () => {
    expect(src).toMatch(/if \(!m \|\| !c \|\| follow\.value \|\| navigating\.value \|\| moveTarget\.value \|\| !m\.getContainer\(\)\.clientWidth\) return;/);
    expect(src).toContain("if (m.isMoving()) m.once('moveend', () => requestAnimationFrame(showCone));");
    expect(src).toMatch(/if \(!drawn \|\| !key \|\| key === coneShownFor\) return;/);
  });
  test('the map (cones and the raised selected pin) stays under the map buttons, the pills and the card', () => {
    expect(src).toMatch(/\.map \{[^}]*z-index: 0;/);
    expect(src).toMatch(/\.fabs \{[^}]*z-index: 3;/);
    expect(src).toMatch(/\.top \{[^}]*z-index: 3;/);
    expect(src).toMatch(/\.bottom \{[^}]*z-index: 3;/);
  });
  test('asked while the map is hidden behind Spots or a spot page (a 0 x 0 map): done when it shows, after the fly there', () => {
    expect(src).toMatch(/if \(!mapShowing\.value \|\| !m\.getContainer\(\)\.clientWidth \|\| pendingFly\) return void \(coneShowPending = true\);/);
    const enter = src.slice(src.indexOf('onIonViewDidEnter(() => {'));
    expect(enter.indexOf('if (coneShowPending) showConeSoon();')).toBeGreaterThan(enter.indexOf('if (pendingFly) fly(pendingFly);'));
  });
  test('"Show scent cone from here" names the spot', () => {
    expect(readFileSync('src/views/WaypointPage.vue', 'utf8')).toContain('mapBus.setScentCone({ origin: c, name: w.value!.name });');
  });
});
