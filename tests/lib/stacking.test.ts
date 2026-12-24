/** Stacked spots on the map: group badges for overlapping markers, label collisions, group taps. */
import { ref } from 'vue';

vi.mock('@ionic/vue', () => ({ useBackButton: vi.fn(() => ({ unregister: vi.fn() })) }));

import { mapTapClosesSpot, spotBackHandler, STACK_PX, tapGroup } from '../../src/composables/spotSelection';
import { mapBus } from '../../src/lib/mapBus';
import { groupElement, setLabelShown, setMarkerStacked, waypointElement } from '../../src/map/markers';
import { draftWaypoint } from '../../src/lib/markups';
import { CENTER_MARK_R, centerMarkCovers, clearOfSelected, groupLabel, groupStacks, guessLabelWidth, labelBox, pinBox, placeLabels, selectedBox, type ScreenSpot } from '../../src/map/stacking';
import { readFileSync } from 'node:fs';

const at = (id: string, x: number, y: number, created = 0): ScreenSpot => ({ id, x, y, created });

beforeEach(() => mapBus.reset());

describe('groupStacks', () => {
  test('stacks of 2, 3 and 5 become groups, oldest first; a lone spot stays single', () => {
    const spots = [
      at('a1', 100, 100, 3), at('a2', 104, 98, 1),
      at('b1', 300, 300, 5), at('b2', 306, 302, 2), at('b3', 298, 309, 4),
      ...[0, 1, 2, 3, 4].map((i) => at(`c${i}`, 500 + i * 4, 100 + (i % 2) * 5, 10 + i)),
      at('lone', 200, 600, 0),
    ];
    const { groups, singles } = groupStacks(spots);
    expect(groups).toEqual([['a2', 'a1'], ['b2', 'b3', 'b1'], ['c0', 'c1', 'c2', 'c3', 'c4']]);
    expect(singles).toEqual(['lone']);
  });
  test('the split distance: STACK_PX apart is two singles; a pixel closer is a group', () => {
    expect(groupStacks([at('a', 0, 0), at('b', STACK_PX, 0)]).groups).toEqual([]);
    expect(groupStacks([at('a', 0, 0), at('b', STACK_PX - 1, 0)]).groups).toEqual([['a', 'b']]);
  });
  test('zooming in splits a group (same spots, distances doubled each zoom level)', () => {
    const z = (k: number) => [at('cam1', 0, 0, 1), at('cam2', 4 * k, -4 * k, 2), at('feeder', 6 * k, 2 * k, 3)];
    expect(groupStacks(z(1)).groups).toHaveLength(1);
    expect(groupStacks(z(8)).groups).toHaveLength(0); // 3 zoom levels in: 32 px+ apart
  });
  test('chained (a fence line of spots 20 px apart): one group, so no two markers left overlap', () => {
    const line = [0, 1, 2, 3].map((i) => at(`f${i}`, i * 20, 0, i));
    expect(groupStacks(line).groups).toEqual([['f0', 'f1', 'f2', 'f3']]);
  });
  test('the selected spot never joins a group (selected mode wins); the rest still group', () => {
    const spots = [at('cam1', 0, 0, 1), at('cam2', 3, 3, 2), at('feeder', 5, -2, 3)];
    expect(groupStacks(spots, 'cam2')).toEqual({ groups: [['cam1', 'feeder']], singles: ['cam2'] });
    // a stack of 2 with one selected: two singles
    expect(groupStacks(spots.slice(0, 2), 'cam1')).toEqual({ groups: [], singles: ['cam1', 'cam2'] });
    // a selected id that isn't on screen isn't invented
    expect(groupStacks(spots, 'gone').singles).toEqual([]);
  });
  test('the same answer wherever the stack is on screen (pan-stable)', () => {
    const s = [at('a', 10, 10, 2), at('b', 14, 12, 1), at('c', 80, 10, 3)];
    const moved = s.map((p) => ({ ...p, x: p.x + 1234.5, y: p.y - 777.25 }));
    expect(groupStacks(moved)).toEqual(groupStacks(s));
  });
  test('200 spots lay out fast', () => {
    const many = Array.from({ length: 200 }, (_, i) => at(`s${i}`, (i * 37) % 400, (i * 53) % 800, i));
    const t = performance.now();
    for (let k = 0; k < 50; k++) groupStacks(many);
    expect((performance.now() - t) / 50).toBeLessThan(5);
  });
});

describe('placeLabels', () => {
  const W = 70;
  test('side by side labels that would overlap: the older one shows, both pins stay', () => {
    const shown = placeLabels([
      { id: 'new', x: 140, y: 100, w: W, rank: 2 },
      { id: 'old', x: 100, y: 100, w: W, rank: 1 },
    ]);
    expect([...shown]).toEqual(['old']);
  });
  test('far enough apart: both show', () => {
    expect(placeLabels([{ id: 'a', x: 100, y: 100, w: W, rank: 1 }, { id: 'b', x: 200, y: 100, w: W, rank: 2 }]).size).toBe(2);
  });
  test('a label running over another marker\'s pin hides; the marker above it keeps its own', () => {
    // b's pin sits just below a: a's label would cover it
    const shown = placeLabels([{ id: 'a', x: 100, y: 100, w: W, rank: 1 }, { id: 'b', x: 100, y: 135, w: W, rank: 2 }]);
    expect(shown.has('a')).toBe(false);
    expect(shown.has('b')).toBe(true);
  });
  test('a long name is capped and collides like any other', () => {
    // bold 12 px labels (readable with old eyes, in a moving truck)
    expect(guessLabelWidth('South fork water tank by the old windmill')).toBe(130);
    expect(guessLabelWidth('Big oak')).toBeLessThan(60);
    const shown = placeLabels([
      { id: 'long', x: 100, y: 100, w: 130, rank: 1 },
      { id: 'oak', x: 190, y: 104, w: guessLabelWidth('Big oak'), rank: 2 },
    ]);
    expect([...shown]).toEqual(['long']);
  });
  test('the selected spot\'s label always shows, and wins over older ones', () => {
    const shown = placeLabels([
      { id: 'old', x: 100, y: 100, w: W, rank: 1 },
      { id: 'sel', x: 110, y: 100, w: W, rank: -Infinity, selected: true },
    ]);
    expect([...shown]).toEqual(['sel']);
  });
  test('boxes: label below the pin, the selected one lower and bigger', () => {
    expect(labelBox(0, 0, 40).y0).toBeGreaterThan(pinBox(0, 0).y1 - 2 - 1);
    expect(labelBox(0, 0, 40, true).y0).toBeGreaterThan(labelBox(0, 0, 40).y0);
    expect(pinBox(0, 0, true).x1).toBeGreaterThan(pinBox(0, 0).x1);
  });
});

describe('group badge and taps', () => {
  test('badge: count, "3 spots", names for screen readers; a tap doesn\'t reach the map', () => {
    const onTap = vi.fn();
    const el = groupElement(['Creek camera', 'Draw camera', 'Corn feeder'], onTap);
    expect(el.querySelector('.wp-pin')!.textContent).toBe('3');
    expect(el.querySelector('.wp-label')!.textContent).toBe('3 spots');
    expect(el.getAttribute('aria-label')).toBe('3 spots: Creek camera, Draw camera, Corn feeder');
    const parent = document.createElement('div');
    const mapClick = vi.fn();
    parent.addEventListener('click', mapClick);
    parent.appendChild(el);
    el.click();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(mapClick).not.toHaveBeenCalled();
    expect(groupLabel(5)).toBe('5 spots');
  });
  test('badge names are text, not HTML', () => {
    const el = groupElement(['<b>x</b>', 'y'], () => {});
    expect(el.querySelector('b')).toBeNull();
  });
  test('hidden-in-group and label-off classes', () => {
    const el = waypointElement({ ...draftWaypoint(-108.45, 33.3, 'camera', 'Creek camera'), id: 'c' }, () => {});
    setMarkerStacked(el, true);
    setLabelShown(el, false);
    expect(el.className).toContain('stacked');
    expect(el.className).toContain('label-off');
    setMarkerStacked(el, false);
    setLabelShown(el, true);
    expect(el.className).not.toContain('stacked');
    expect(el.className).not.toContain('label-off');
  });
  test('group tap -> chooser (a copy) -> pick selects; the selection survives until a pick', () => {
    const choosing = ref<string[] | null>(null);
    const members = ['cam1', 'cam2', 'feeder'];
    mapBus.selectSpot('stand');
    tapGroup(members, choosing);
    expect(choosing.value).toEqual(members);
    expect(choosing.value).not.toBe(members);
    expect(mapBus.selectedSpot).toBe('stand');
  });
  test('group tap -> chooser: empty map tap closes the chooser only (no parcel), then the selection', () => {
    const choosing = ref<string[] | null>(null);
    mapBus.selectSpot('stand');
    tapGroup(['a', 'b'], choosing);
    expect(mapTapClosesSpot(choosing)).toBe(true);
    expect(choosing.value).toBeNull();
    expect(mapBus.selectedSpot).toBe('stand');
  });
  test('group tap -> chooser: Android back closes it first', () => {
    const choosing = ref<string[] | null>(null);
    tapGroup(['a', 'b'], choosing);
    const next = vi.fn();
    spotBackHandler(() => true, choosing)(next);
    expect(choosing.value).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });
});

describe('clearOfSelected (a stack beside the selected spot)', () => {
  // the reported scene: "Blind" selected (its label chip 44 px wide), a "3 spots" badge just under its label
  const blind = { x: 180, y: 400, w: 44 };
  const hits = (a: ReturnType<typeof pinBox>, b: ReturnType<typeof pinBox>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  test('a badge under the selected label is pushed down just clear of it, and then its label shows too', () => {
    const badge = { id: 'g', x: 180, y: 434 };
    const push = clearOfSelected([badge], blind);
    expect(push.get('g')).toEqual([0, expect.any(Number)]);
    const [dx, dy] = push.get('g')!;
    const moved = { x: badge.x + dx, y: badge.y + dy };
    expect(hits(pinBox(moved.x, moved.y), selectedBox(blind.x, blind.y, blind.w))).toBe(false);
    expect(dy).toBeLessThanOrEqual(30); // just clear, not far off
    // before: its pin sat on the "Blind" chip; after: both labels show, apart
    expect(hits(pinBox(badge.x, badge.y), labelBox(blind.x, blind.y, blind.w, true))).toBe(true);
    const shown = placeLabels([
      { id: 'blind', ...blind, rank: -Infinity, selected: true },
      { id: 'g', x: moved.x, y: moved.y, w: guessLabelWidth(groupLabel(3)), rank: 0 },
    ]);
    expect([...shown].sort()).toEqual(['blind', 'g']);
  });
  test('a badge right under the selected pin goes to the nearer side; one above goes up', () => {
    const [dx, dy] = clearOfSelected([{ id: 'g', x: 170, y: 405 }], blind).get('g')!;
    expect(dy).toBe(0);
    expect(dx).toBeLessThan(0);
    expect(hits(pinBox(170 + dx, 405), selectedBox(blind.x, blind.y, blind.w))).toBe(false);
    const up = clearOfSelected([{ id: 'u', x: 182, y: 370 }], blind).get('u')!;
    expect(up[0]).toBe(0);
    expect(up[1]).toBeLessThan(0);
  });
  test('markers already clear are left where they are', () => {
    expect(clearOfSelected([{ id: 'far', x: 180, y: 480 }, { id: 'side', x: 240, y: 400 }], blind).size).toBe(0);
  });
  test('MapPage pushes the badges and spots it finds (markers keep their -15 px pin offset) before placing labels', () => {
    const src = readFileSync('src/views/MapPage.vue', 'utf8');
    const i = src.indexOf('clearOfSelected(placed.filter((p) => !p.selected), selItem, keepClearBoxes(m))');
    expect(i).toBeGreaterThan(0);
    expect(src.indexOf('marker?.setOffset([dx, dy - 15]);', i)).toBeGreaterThan(i);
    expect(src.indexOf('const shown = placeLabels(placed);', i)).toBeGreaterThan(i);
  });
});

describe('clearOfSelected keeps pushed badges clear of the card and the map buttons', () => {
  // a selected spot low on the screen: its label chip ends just above the card (top at y 520)
  const sel = { x: 150, y: 470, w: 70 };
  const CARD = { x0: 0, y0: 520, x1: 360, y1: 800 };
  const FABS = { x0: 290, y0: 110, x1: 350, y1: 400 };
  const hits = (a: ReturnType<typeof pinBox>, b: ReturnType<typeof pinBox>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const footprint = (x: number, y: number, w: number) => [pinBox(x, y), labelBox(x, y, w)];
  test('a "2 spots" badge just under the label would go down under the card: pushed sideways instead', () => {
    const badge = { id: 'g', x: 152, y: 505, w: guessLabelWidth(groupLabel(2)) };
    // without the card: the shortest push is down, under the card
    const [, dyFree] = clearOfSelected([badge], sel).get('g')!;
    expect(dyFree).toBeGreaterThan(0);
    expect(footprint(badge.x, badge.y + dyFree, badge.w).some((b) => hits(b, CARD))).toBe(true);
    // with it: clear of the card and of the selected spot
    const [dx, dy] = clearOfSelected([badge], sel, [CARD]).get('g')!;
    const fp = footprint(badge.x + dx, badge.y + dy, badge.w);
    expect(fp.some((b) => hits(b, CARD))).toBe(false);
    expect(hits(pinBox(badge.x + dx, badge.y + dy), selectedBox(sel.x, sel.y, sel.w))).toBe(false);
  });
  test('never pushed under the map buttons either', () => {
    const right = { x: 280, y: 300, w: 60 };
    const badge = { id: 'r', x: 300, y: 300, w: 40 };
    const [dx, dy] = clearOfSelected([badge], right, [FABS]).get('r')!;
    expect(footprint(badge.x + dx, badge.y + dy, badge.w).some((b) => hits(b, FABS))).toBe(false);
  });
  test('boxed in on every side: the shortest push still clears the selected pin', () => {
    const badge = { id: 'g', x: 150, y: 470 };
    const all = [{ x0: -1000, y0: -1000, x1: 1000, y1: 1000 }];
    const [dx, dy] = clearOfSelected([badge], sel, all).get('g')!;
    expect(hits(pinBox(badge.x + dx, badge.y + dy), selectedBox(sel.x, sel.y, sel.w))).toBe(false);
  });
  test('MapPage passes the card and the map buttons, and lays out again once the card is up', () => {
    const src = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(src).toMatch(/function keepClearBoxes[\s\S]*?\.card-slot > \*[\s\S]*?\.fabs/);
    expect(src).toContain('void nextTick(queueStackLayout); // again once the card is up');
  });
});

describe('centerMarkCovers (the map-center + over the selected pin)', () => {
  test('on the selected pin, or a few pixels off: covered; clear of its rings: not', () => {
    expect(centerMarkCovers(180, 400, [{ x: 180, y: 400, selected: true }])).toBe(true);
    expect(centerMarkCovers(180, 400, [{ x: 200, y: 420, selected: true }])).toBe(true); // inside the 26 px rings
    expect(centerMarkCovers(180, 400, [{ x: 180, y: 400 - 26 - CENTER_MARK_R - 1, selected: true }])).toBe(false);
    expect(centerMarkCovers(180, 400, [{ x: 180, y: 510, selected: true }])).toBe(false); // a selected spot lifted above its card
    expect(centerMarkCovers(180, 400, [])).toBe(false);
  });
  test('an ordinary pin (the spot a cone was asked from) is smaller', () => {
    expect(centerMarkCovers(180, 400, [{ x: 205, y: 400 }])).toBe(true);
    expect(centerMarkCovers(180, 400, [{ x: 180 + 15 + CENTER_MARK_R + 1, y: 400 }])).toBe(false);
  });
  test('MapPage hides the + while it covers a pin and dims it while a spot is selected', () => {
    const src = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(src).toMatch(/v-if="showCenterMark && !centerOnPin"/);
    expect(src).toMatch(/:class="\{ quiet: !!selectedSpot \}"/);
    expect(src).toContain("m.on('move', checkCenterMark);");
    expect(src).toMatch(/\.center-mark\.quiet \{\s*opacity: 0\.4;/);
  });
  test('its watch comes after moveTarget (showCenterMark reads it: watching it any earlier stopped the map from starting)', () => {
    const src = readFileSync('src/views/MapPage.vue', 'utf8');
    const decl = src.indexOf('const moveTarget = computed');
    const w = src.indexOf('watch([showCenterMark,');
    expect(decl).toBeGreaterThan(0);
    expect(w).toBeGreaterThan(decl);
  });
});
