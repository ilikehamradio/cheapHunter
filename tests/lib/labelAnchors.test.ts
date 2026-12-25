/** Area labels (saved shapes, public land names) on the clear map, and the map's corner controls above the panels. */
import { readFileSync } from 'node:fs';
import { areaLabelPoint, clipRing, guessAreaLabel, insidePoint, lineLabelPoint, pointInRing, ringArea, type Pt } from '../../src/map/labelAnchors';
import { controlsBottom, CONTROLS_GAP } from '../../src/map/mapControls';
import { GROUPS, SOURCES } from '../../src/map/layers';

// a 360 x 780 phone: search bar and pills down to y 130, map buttons on the right from 110 to 420, toolbar from 700
const clear = { x0: 6, y0: 136, x1: 354, y1: 694 };
const fabs = { x0: 290, y0: 110, x1: 360, y1: 420 };
const hit = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const boxAt = (p: Pt, s: { w: number; h: number }) => ({ x0: p[0] - s.w / 2, y0: p[1] - s.h / 2, x1: p[0] + s.w / 2, y1: p[1] + s.h / 2 });
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

describe('geometry', () => {
  test('clipping a ring to a box keeps the part inside', () => {
    const c = clipRing(rect(-50, -50, 50, 50), { x0: 0, y0: 0, x1: 100, y1: 100 });
    expect(ringArea(c)).toBeCloseTo(2500);
    expect(clipRing(rect(200, 200, 300, 300), { x0: 0, y0: 0, x1: 100, y1: 100 })).toEqual([]);
  });
  test('a point inside: the centroid, or for a C shape the middle of its widest stretch', () => {
    expect(insidePoint(rect(0, 0, 100, 100).slice(0, -1))).toEqual([50, 50]);
    // a C opening to the right: the centroid falls in the gap
    const c: Pt[] = [[0, 0], [100, 0], [100, 20], [20, 20], [20, 80], [100, 80], [100, 100], [0, 100]];
    const p = insidePoint(c)!;
    expect(pointInRing(p, c)).toBe(true);
  });
  test('label sizes: long names wrap at about 10 em, like the map draws them', () => {
    expect(guessAreaLabel('Bench hunt area').h).toBe(15);
    const long = guessAreaLabel('Catoosa Wildlife Management Area - Crooked Fork');
    expect(long.w).toBe(120);
    expect(long.h).toBeGreaterThan(15);
  });
});

describe('areaLabelPoint', () => {
  const size = guessAreaLabel('Bench hunt area');
  test('an area on the open map: its label in its middle', () => {
    const p = areaLabelPoint([rect(60, 300, 200, 400)], size, clear, [fabs])!;
    expect(p[0]).toBeCloseTo(130);
    expect(p[1]).toBeCloseTo(350);
  });
  test('the reported scene: "Bench hunt area" running under the map buttons is labeled left of them, whole', () => {
    // the shape spans x 220 to 330, y 230 to 330: its middle (275) sits under the buttons (from 290)
    const p = areaLabelPoint([rect(220, 230, 330, 330)], size, clear, [fabs])!;
    expect(p).not.toBeNull();
    expect(hit(boxAt(p, size), fabs)).toBe(false);
    expect(boxAt(p, size).x0).toBeGreaterThanOrEqual(clear.x0);
    expect(p[1]).toBeGreaterThan(230);
    expect(p[1]).toBeLessThan(330);
  });
  test('an area under the status bar and search bar: labeled below them, never in that strip', () => {
    // a WMA whose middle is far above the screen: only its lower part is on the clear map
    const p = areaLabelPoint([rect(-400, -900, 360, 300)], guessAreaLabel('Catoosa WMA - Crooked Fork'), clear, [fabs])!;
    expect(boxAt(p, guessAreaLabel('Catoosa WMA - Crooked Fork')).y0).toBeGreaterThanOrEqual(clear.y0);
  });
  test('an area at the screen\'s edge: the label slides in so it is never cut off', () => {
    const p = areaLabelPoint([rect(-300, 500, 90, 600)], size, clear)!;
    expect(p).not.toBeNull();
    expect(boxAt(p, size).x0).toBeGreaterThanOrEqual(clear.x0);
  });
  test('an area off the clear map, or only a sliver of it, gets no label', () => {
    expect(areaLabelPoint([rect(0, 0, 360, 120)], size, clear)).toBeNull(); // all under the top overlays
    expect(areaLabelPoint([rect(-500, 300, 8, 900)], size, clear)).toBeNull(); // a 2 px sliver at the edge
  });
  test('one name over several records: labeled once, in the biggest piece on screen', () => {
    const p = areaLabelPoint([rect(10, 150, 40, 170), rect(50, 450, 250, 650)], size, clear)!;
    expect(p[1]).toBeGreaterThan(450);
  });
});

describe('lineLabelPoint', () => {
  const size = guessAreaLabel('Drag line');
  test('a line: its label near the middle of what shows, clear of the buttons and edges', () => {
    const p = lineLabelPoint([[20, 300], [340, 300]], size, clear, [fabs])!;
    expect(p[1]).toBe(300);
    expect(p[0]).toBeCloseTo(180, -1);
    // its middle under the buttons: the label slides along the line to clear them
    const q = lineLabelPoint([[200, 250], [400, 250]], size, clear, [fabs])!;
    expect(hit(boxAt(q, size), fabs)).toBe(false);
  });
  test('a line all under the top overlays: no label', () => {
    expect(lineLabelPoint([[20, 40], [300, 60]], size, clear)).toBeNull();
  });
});

describe('the map draws the placed labels', () => {
  test('public land names and shape names come from the placed points (one source), parcels keep acres only', () => {
    expect(SOURCES).toContain('labels');
    const src = readFileSync('src/map/layers.ts', 'utf8');
    expect(src).toMatch(/id: 'public-labels', type: 'symbol', source: 'labels'/);
    expect(src).toMatch(/id: 'shapes-label', type: 'symbol', source: 'labels'/);
    expect(GROUPS.shapes).toContain('shapes-label');
    expect(GROUPS.labels).toContain('public-labels');
    // only public land's own name is labeled: never anything from a private parcel
    const page = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(page).toContain("if (f.properties?.kind !== 'public' || !f.properties?.owner) continue;");
  });
});

describe('the scale bar and map credits sit above the bottom panel', () => {
  test('above the highest panel (the measure panel is taller than the toolbar)', () => {
    const bottom = 780;
    expect(controlsBottom(bottom, [700], 84)).toBe(80 + CONTROLS_GAP); // the toolbar
    expect(controlsBottom(bottom, [470, 720], 84)).toBe(310 + CONTROLS_GAP); // the measure panel
    expect(controlsBottom(bottom, [], 84)).toBe(84);
  });
  test('MapPage moves them (cards left out) and keeps the old place as the fallback', () => {
    const page = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(page).toContain("filter((el) => !el.classList.contains('card-slot') && !el.classList.contains('spot-return'))");
    expect(page).toContain('bottom: var(--ctrl-bottom, calc(env(safe-area-inset-bottom, 0px) + 84px));');
    expect(page).toContain("attributionControl: { compact: true }");
    // a card up: they step out of sight (instead of peeking out beside it) and come back when it closes
    expect(page).toContain("cardOpen.value = !!b.querySelector('.card-slot > *');");
    expect(page).toMatch(/\.card-open \.map :deep\(\.maplibregl-ctrl-bottom-right\) \{\n  visibility: hidden;/);
  });
});

describe('area labels keep off the spots', () => {
  const name = 'Catoosa WMA - Crooked Fork';
  const size = guessAreaLabel(name);
  // the reported scene: the WMA covers the whole screen, so its middle is where the spots and the map-center + are
  const wma = [rect(-500, -500, 900, 1300)];
  const spotsAtMiddle = [
    { x0: 160, y0: 390, x1: 200, y1: 430 }, // the + on the map center
    { x0: 120, y0: 430, x1: 260, y1: 480 }, // a spot's pin and label just under it
  ];
  test('a public land name moves to a free place on the area, nearest its middle', () => {
    const p = areaLabelPoint(wma, size, clear, [fabs], spotsAtMiddle)!;
    expect(p).not.toBeNull();
    for (const b of [...spotsAtMiddle, fabs]) expect(hit(boxAt(p, size), b)).toBe(false);
    expect(Math.hypot(p[0] - 180, p[1] - 415)).toBeLessThan(120);
  });
  test('with no free place: a public land name is left off, a shape you drew shows anyway', () => {
    const everywhere = [{ x0: 0, y0: 0, x1: 400, y1: 800 }];
    expect(areaLabelPoint([rect(60, 300, 200, 400)], guessAreaLabel('Bench hunt area'), clear, [], everywhere)).toBeNull();
    expect(areaLabelPoint([rect(60, 300, 200, 400)], guessAreaLabel('Bench hunt area'), clear, [], everywhere, true)).not.toBeNull();
  });
  test('a line label slides along its line off a spot; with no free place it still shows', () => {
    const s = guessAreaLabel('Drag line');
    const spot = [{ x0: 150, y0: 280, x1: 210, y1: 320 }];
    const p = lineLabelPoint([[20, 300], [340, 300]], s, clear, [fabs], spot)!;
    expect(hit(boxAt(p, s), spot[0])).toBe(false);
    expect(lineLabelPoint([[20, 300], [340, 300]], s, clear, [], [{ x0: 0, y0: 0, x1: 400, y1: 800 }])).not.toBeNull();
  });
});
