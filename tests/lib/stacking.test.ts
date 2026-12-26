/** Stacked spots on the map: group badges for overlapping markers, label collisions, group taps. */
import { ref } from 'vue';

vi.mock('@ionic/vue', () => ({ useBackButton: vi.fn(() => ({ unregister: vi.fn() })) }));

import { mapTapClosesSpot, spotBackHandler, STACK_PX, tapGroup } from '../../src/composables/spotSelection';
import { mapBus } from '../../src/lib/mapBus';
import { groupElement, setLabelShown, setMarkerStacked, waypointElement } from '../../src/map/markers';
import { draftWaypoint } from '../../src/lib/markups';
import { clearOfSelected, groupLabel, groupStacks, guessLabelWidth, labelBox, pinBox, placedLabelW, placeLabels, selectedBox, SHORT_LABEL_W, type ScreenSpot } from '../../src/map/stacking';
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
  test('200 spots lay out fast: only nearby spots are compared, so the work grows with the spots, not their square', () => {
    // counted, not timed: a stopwatch limit failed on a busy machine (9.8 ms against 5) with nothing wrong
    const spread = (n: number) => {
      const side = Math.sqrt(n / 200); // the same crowding at every size: the area grows with the spots
      return Array.from({ length: n }, (_, i) => at(`s${i}`, ((i * 37) % 400) * side, ((i * 53) % 800) * side, i));
    };
    const checks = (spots: ScreenSpot[]) => {
      const hypot = vi.spyOn(Math, 'hypot');
      try {
        groupStacks(spots);
        return hypot.mock.calls.length;
      } finally {
        hypot.mockRestore();
      }
    };
    const n200 = checks(spread(200));
    const n800 = checks(spread(800));
    expect(n200).toBeLessThan((200 * 199) / 2 / 10); // far fewer than every pair (19,900)
    expect(n800 / n200).toBeLessThan(6); // 4 times the spots: about 4 times the work (every pair would be 16)
  });
});

describe('placeLabels', () => {
  const W = 70;
  test('side by side labels that would overlap: the older one keeps its place under the pin, the newer moves beside its pin', () => {
    const shown = placeLabels([
      { id: 'new', x: 140, y: 100, w: W, rank: 2 },
      { id: 'old', x: 100, y: 100, w: W, rank: 1 },
    ]);
    expect(shown.get('old')).toBe('below');
    expect(shown.get('new')).toBe('right');
  });
  test('boxed in on every side: the label hides, the pin stays', () => {
    const shown = placeLabels([
      { id: 'old', x: 100, y: 100, w: W, rank: 1 }, // takes below-left
      { id: 'east', x: 200, y: 100, w: W, rank: 2 }, // its pin blocks the right
      { id: 'north', x: 140, y: 55, w: W, rank: 3 }, // its pin blocks above
      { id: 'new', x: 140, y: 100, w: W, rank: 4 },
    ]);
    expect(shown.has('new')).toBe(false);
    expect(shown.get('old')).toBe('below');
  });
  test('far enough apart: both show under their pins', () => {
    const shown = placeLabels([{ id: 'a', x: 100, y: 100, w: W, rank: 1 }, { id: 'b', x: 200, y: 100, w: W, rank: 2 }]);
    expect([...shown.values()]).toEqual(['below', 'below']);
  });
  test('a label that would run over another marker\'s pin moves beside its own pin; the marker below keeps its own', () => {
    // b's pin sits just below a: a's label under it would cover b
    const shown = placeLabels([{ id: 'a', x: 100, y: 100, w: W, rank: 1 }, { id: 'b', x: 100, y: 135, w: W, rank: 2 }]);
    expect(shown.get('a')).toBe('right');
    expect(shown.get('b')).toBe('below');
  });
  test('a long name is capped and collides like any other', () => {
    // bold 12 px labels (readable with old eyes, in a moving truck)
    expect(guessLabelWidth('South fork water tank by the old windmill')).toBe(130);
    expect(guessLabelWidth('Big oak')).toBeLessThan(60);
    const shown = placeLabels([
      { id: 'long', x: 100, y: 100, w: 130, rank: 1 },
      { id: 'oak', x: 190, y: 104, w: guessLabelWidth('Big oak'), rank: 2 },
    ]);
    expect(shown.get('long')).toBe('below');
    expect(shown.get('oak')).toBe('right');
  });
  test('the reported zoom 16 scene: "Creek camera" beside a "2 spots" badge keeps its label (beside its pin)', () => {
    // the badge is older (its oldest spot), so it keeps the place under its pin; before, Creek camera's label hid
    const shown = placeLabels([
      { id: 'badge', x: 180, y: 300, w: guessLabelWidth(groupLabel(2)), rank: 1 },
      { id: 'creek', x: 140, y: 290, w: guessLabelWidth('Creek camera'), rank: 5 },
    ], { view: { w: 360, h: 700 } });
    expect(shown.get('badge')).toBe('below');
    expect(shown.get('creek')).toBe('left');
  });
  test('never cut off at the screen\'s edge: a spot at the left edge labels to its right, at the right edge to its left', () => {
    const view = { w: 360, h: 700 };
    expect(placeLabels([{ id: 'l', x: 12, y: 300, w: W, rank: 1 }], { view }).get('l')).toBe('right');
    expect(placeLabels([{ id: 'r', x: 348, y: 300, w: W, rank: 1 }], { view }).get('r')).toBe('left');
    expect(placeLabels([{ id: 'b', x: 180, y: 690, w: W, rank: 1 }], { view }).get('b')).toBe('right');
    // a pin in a corner with a wide label: no side fits whole, so it hides rather than show cut in two
    expect(placeLabels([{ id: 'c', x: 5, y: 695, w: 130, rank: 1 }], { view }).has('c')).toBe(false);
  });
  test('labels keep clear of the controls over the map (search bar, map buttons, card): another side, or hidden', () => {
    const fabs = { x0: 290, y0: 110, x1: 360, y1: 420 };
    const search = { x0: 12, y0: 30, x1: 348, y1: 80 };
    // right next to the map buttons: its label goes left rather than under them
    expect(placeLabels([{ id: 'a', x: 262, y: 200, w: W, rank: 1 }], { avoid: [fabs] }).get('a')).toBe('left');
    // just under the search bar: the label stays under its pin (the bar is above)
    expect(placeLabels([{ id: 's', x: 180, y: 96, w: W, rank: 1 }], { avoid: [search] }).get('s')).toBe('below');
    // a pin peeking out under the search bar: its label can't go above (under the bar)
    expect(placeLabels([{ id: 'p', x: 180, y: 100, w: W, rank: 1 }, { id: 'q', x: 180, y: 135, w: W, rank: 0 }, { id: 'e', x: 250, y: 100, w: W, rank: 0 }, { id: 'w', x: 110, y: 100, w: W, rank: 0 }], { avoid: [search] }).has('p')).toBe(false);
  });
  test('the selected spot\'s label always shows under its pin, and wins over older ones', () => {
    const shown = placeLabels([
      { id: 'old', x: 100, y: 100, w: W, rank: 1 },
      { id: 'sel', x: 110, y: 100, w: W, rank: -Infinity, selected: true },
    ], { avoid: [{ x0: 0, y0: 0, x1: 400, y1: 400 }] });
    expect(shown.get('sel')).toBe('below');
    expect(shown.has('old')).toBe(false);
  });
  test('boxes: label below the pin, the selected one lower and bigger; beside and above clear of the pin', () => {
    expect(labelBox(0, 0, 40).y0).toBeGreaterThan(pinBox(0, 0).y1 - 2 - 1);
    expect(labelBox(0, 0, 40, true).y0).toBeGreaterThan(labelBox(0, 0, 40).y0);
    expect(pinBox(0, 0, true).x1).toBeGreaterThan(pinBox(0, 0).x1);
    expect(labelBox(0, 0, 40, false, 'right').x0).toBeGreaterThanOrEqual(pinBox(0, 0).x1 - 2);
    expect(labelBox(0, 0, 40, false, 'left').x1).toBeLessThanOrEqual(pinBox(0, 0).x0 + 2);
    expect(labelBox(0, 0, 40, false, 'above').y1).toBeLessThanOrEqual(pinBox(0, 0).y0 + 2);
    // the selected spot's chip is always under it, whatever side is asked
    expect(labelBox(0, 0, 40, true, 'right')).toEqual(labelBox(0, 0, 40, true));
  });
  test('markers: the label side becomes a class (beside or above the pin), or the label hides', () => {
    const el = groupElement(['A', 'B'], () => {});
    setLabelShown(el, 'right');
    expect(el.classList.contains('lbl-right')).toBe(true);
    setLabelShown(el, 'above');
    expect([el.classList.contains('lbl-right'), el.classList.contains('lbl-above')]).toEqual([false, true]);
    setLabelShown(el, false);
    expect(el.classList.contains('label-off')).toBe(true);
    expect(el.classList.contains('lbl-above')).toBe(false);
    setLabelShown(el, true);
    expect(el.className).toBe('wp-marker wp-group');
    const css = readFileSync('src/map/markers.css', 'utf8');
    for (const s of ['right', 'left', 'above']) expect(css).toContain(`.wp-marker.lbl-${s} .wp-label`);
  });
  const hits = (a: ReturnType<typeof pinBox>, b: ReturnType<typeof pinBox>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  test('a crowded long name tries its short form ("Feeder came…") on every side before it hides (A19)', () => {
    const view = { w: 360, h: 700 };
    // a long name boxed in: an older label under it, the map buttons right, an older spot's pin left, a pin above
    const items = [
      { id: 'old', x: 100, y: 300, w: 130, rank: 1 },
      { id: 'feeder', x: 120, y: 260, w: 130, rank: 5 },
      { id: 'west', x: 20, y: 260, w: 40, rank: 2 },
      { id: 'north', x: 120, y: 225, w: 40, rank: 3 },
    ];
    const fabs = { x0: 236, y0: 100, x1: 360, y1: 500 };
    const shown = placeLabels(items, { view, avoid: [fabs] });
    expect(shown.get('old')).toBe('below');
    expect(shown.has('feeder')).toBe(true);
    expect(shown.short.has('feeder')).toBe(true);
    expect(shown.short.has('old')).toBe(false);
    // its short box keeps clear of everything, like a full one
    const box = labelBox(120, 260, placedLabelW(130, true), false, shown.get('feeder')!);
    expect(hits(box, fabs)).toBe(false);
    expect(hits(box, labelBox(100, 300, 130))).toBe(false);
    // a short name has no shorter form: it hides as before
    const boxed = placeLabels([{ id: 'a', x: 100, y: 100, w: 70, rank: 1 }, { id: 'e', x: 200, y: 100, w: 70, rank: 2 }, { id: 'n', x: 140, y: 55, w: 70, rank: 3 }, { id: 'new', x: 140, y: 100, w: 70, rank: 4 }]);
    expect(boxed.has('new')).toBe(false);
    expect(boxed.short.size).toBe(0);
    // no room even short: hidden, the pin stays
    expect(placeLabels([{ id: 'c', x: 5, y: 695, w: 130, rank: 1 }], { view }).has('c')).toBe(false);
    expect(placedLabelW(130, true)).toBe(SHORT_LABEL_W);
    expect(placedLabelW(50, true)).toBe(50);
  });
  test('markers: a short label gets .lbl-short (smaller, cut with …); shown in full or hidden, it drops it', () => {
    const el = waypointElement({ ...draftWaypoint(-108.45, 33.3, 'camera', 'Feeder camera by the food plot gate'), id: 'f' }, () => {});
    setLabelShown(el, 'left', true);
    expect([el.classList.contains('lbl-left'), el.classList.contains('lbl-short')]).toEqual([true, true]);
    // the full name stays in the screen-reader name
    expect(el.getAttribute('aria-label')).toContain('Feeder camera by the food plot gate');
    setLabelShown(el, 'below');
    expect(el.classList.contains('lbl-short')).toBe(false);
    setLabelShown(el, false, true);
    expect(el.classList.contains('lbl-short')).toBe(false);
    const css = readFileSync('src/map/markers.css', 'utf8');
    expect(css).toMatch(new RegExp(`\\.wp-marker\\.lbl-short \\.wp-label \\{\\s*max-width: ${SHORT_LABEL_W}px;\\s*font-size: 11px;`));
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
    expect([...shown.keys()].sort()).toEqual(['blind', 'g']);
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
    expect(src.indexOf('const shown = placeLabels(placed, { avoid: overlayBoxes(m), view: { w: wd, h: ht } });', i)).toBeGreaterThan(i);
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

describe('the map-center + (drawn over everything on the map)', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  const css = (sel: string) => {
    const m = new RegExp(`\\n${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(src);
    if (!m) throw new Error(`no CSS rule for ${sel}`);
    return m[1];
  };
  const z = (sel: string) => Number(/z-index: (\d+)/.exec(css(sel))?.[1]);
  test('above the map, which holds every marker, badge, label, cone, track and land line', () => {
    expect(z('.center-mark')).toBeGreaterThan(z('.map'));
    // a sibling after the map (an empty element MapLibre fills), not inside it: no marker can be stacked over it
    const tpl = src.slice(src.indexOf('<template>'));
    const mapEl = tpl.indexOf('<div ref="mapEl" class="map" />');
    expect(mapEl).toBeGreaterThan(0);
    expect(tpl.indexOf('class="center-mark"')).toBeGreaterThan(mapEl);
  });
  test('below the top bar, the map buttons and the card, and it takes no taps', () => {
    for (const sel of ['.top', '.fabs', '.bottom']) expect(z('.center-mark')).toBeLessThan(z(sel));
    expect(css('.center-mark')).toContain('pointer-events: none;');
  });
  test('always shown with the map center (no hiding over a pin, no fading while a spot is picked)', () => {
    expect(src).toMatch(/<div v-if="showCenterMark" class="center-mark"/);
    expect(src).not.toContain('centerOnPin');
    expect(src).not.toMatch(/\.center-mark\.quiet/);
  });
  test('a dark + in a white outline, so it reads over any marker', () => {
    const svg = /class="center-mark"[\s\S]*?<\/svg>/.exec(src)![0];
    const strokes = [...svg.matchAll(/stroke="([^"]+)" stroke-width="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])] as const);
    expect(strokes).toEqual([['#fff', 6], ['#1b1b1b', 2.5]]); // the wide white one first, under the dark one
  });
});
