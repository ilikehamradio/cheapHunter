/**
 * Short phones: a card never covers a map button (the ones that don't fit go behind More), the card caps its height and
 * scrolls inside (its actions never run behind the toolbar), and markers under the bars fade and take no taps.
 */
import { readFileSync } from 'node:fs';
import { CARD_FAB_SLOTS, cardCap, EDIT_FAB_SLOTS, overlayBottom, cardComfort, COMFORT_CARD_PX, FAB_CLEAR_PX, FAB_SLOT_PX, fabsBeside, fitFabs, MIN_CARD_PX, toolsBadge } from '../../src/map/fabFit';
import { underOverlay } from '../../src/map/stacking';

const FABS = ['layers', 'locate', 'mark', 'scent'] as const;
/** Room for n buttons exactly (the last one has no gap under it). */
const roomFor = (n: number) => n * FAB_SLOT_PX - 6;

describe('fitFabs', () => {
  test('all four show when they fit (a tall phone, or no card)', () => {
    expect(fitFabs(FABS, roomFor(4))).toEqual({ shown: [...FABS], more: [] });
    expect(fitFabs(FABS, 900)).toEqual({ shown: [...FABS], more: [] });
  });
  test('one short: the last two go behind More, which takes the last slot', () => {
    expect(fitFabs(FABS, roomFor(4) - 1)).toEqual({ shown: ['layers', 'locate'], more: ['mark', 'scent'] });
  });
  test('room for two: Layers and More', () => {
    expect(fitFabs(FABS, roomFor(2))).toEqual({ shown: ['layers'], more: ['locate', 'mark', 'scent'] });
  });
  test('room for one: only More, listing them all', () => {
    expect(fitFabs(FABS, roomFor(1))).toEqual({ shown: [], more: [...FABS] });
  });
  test('no room at all: none show (nothing covered), and no More either', () => {
    expect(fitFabs(FABS, roomFor(1) - 1)).toEqual({ shown: [], more: [] });
    expect(fitFabs(FABS, -50)).toEqual({ shown: [], more: [] });
  });
  test('the compass, last in the column, is the first to go behind More', () => {
    const five = [...FABS, 'compass'];
    expect(fitFabs(five, roomFor(4)).more).toEqual(['scent', 'compass']);
  });
  test('the shown buttons and More never reach past the room', () => {
    for (let room = 0; room < 400; room += 7) {
      const { shown, more } = fitFabs(FABS, room);
      const slots = shown.length + (more.length ? 1 : 0);
      if (slots) expect(roomFor(slots)).toBeLessThanOrEqual(room);
      expect(shown.length + more.length === FABS.length || slots === 0).toBe(true);
    }
  });
});

describe('cardCap', () => {
  test('the quick edit keeps only Map tools beside it: one more button of room (short phone)', () => {
    expect(cardCap(546, 134, 4, FAB_SLOT_PX, EDIT_FAB_SLOTS) - cardCap(546, 134, 4)).toBe(FAB_SLOT_PX);
    expect(cardCap(706, 136, 4, FAB_SLOT_PX, EDIT_FAB_SLOTS)).toBe(cardCap(706, 136, 4)); // a tall phone: no change
  });
  // 360 x 640 with a 24 px status bar: the buttons start at 134; the card's bottom sits at 546 (above the toolbar)
  test('a tall phone (360 x 800): the card stops under all four buttons, as before, so none go behind More', () => {
    const cap = cardCap(706, 136, 4);
    expect(cap).toBe(706 - 136 - roomFor(4) - FAB_CLEAR_PX);
    expect(cap).toBeGreaterThanOrEqual(COMFORT_CARD_PX);
    expect(fitFabs(FABS, 706 - cap - FAB_CLEAR_PX - 136).more).toEqual([]);
  });
  test('a short phone: the card stops where Layers and More still fit above it', () => {
    const cap = cardCap(546, 134, 4);
    expect(cap).toBe(546 - 134 - (CARD_FAB_SLOTS * FAB_SLOT_PX - 6 + FAB_CLEAR_PX));
    // what's left above the capped card fits the two buttons
    expect(fitFabs(FABS, 546 - cap - FAB_CLEAR_PX - 134).shown).toEqual(['layers']);
  });
  test('a very short screen (landscape): never under the minimum; the buttons step aside instead', () => {
    expect(cardCap(300, 134, 4)).toBe(MIN_CARD_PX);
    const room = 300 - MIN_CARD_PX - FAB_CLEAR_PX - 134;
    expect(fitFabs(FABS, room)).toEqual({ shown: [], more: [] });
  });
});

describe('underOverlay', () => {
  const bar = { x0: 12, y0: 34, x1: 348, y1: 78 }; // the search bar
  const pin = (x: number, y: number) => ({ x0: x - 15, y0: y - 15, x1: x + 15, y1: y + 15 });
  test('a pin half under the search bar is under it', () => {
    expect(underOverlay(pin(60, 80), [bar])).toBe(true);
    expect(underOverlay(pin(60, 55), [bar])).toBe(true);
  });
  test('a pin clear of it (or just touching its edge) is not', () => {
    expect(underOverlay(pin(60, 120), [bar])).toBe(false);
    expect(underOverlay(pin(60, 78 + 15 - 1), [bar])).toBe(false);
  });
  test('any of the overlays counts', () => {
    const fab = { x0: 302, y0: 134, x1: 348, y1: 180 };
    expect(underOverlay(pin(320, 150), [bar, fab])).toBe(true);
    expect(underOverlay(pin(200, 300), [bar, fab])).toBe(false);
  });
});

describe('fabsBeside (the compass steps aside first)', () => {
  const five = ['layers', 'locate', 'mark', 'scent', 'compass'];
  test('north up and room for all: all five', () => {
    expect(fabsBeside(five, true, () => true)).toEqual(five);
  });
  test('north up and not enough room: the compass steps aside, the others stay', () => {
    expect(fabsBeside(five, true, (n) => n < 5)).toEqual(five.slice(0, 4));
  });
  test('turned, or turning with you: the compass stays (it puts north back up)', () => {
    expect(fabsBeside(five, false, () => false)).toEqual(five);
  });
  test('cardComfort: true only when the card keeps COMFORT_CARD_PX under all the buttons', () => {
    const top = 100;
    const need = (n: number) => top + n * FAB_SLOT_PX - 6 + FAB_CLEAR_PX + COMFORT_CARD_PX;
    expect(cardComfort(need(5), top, 5)).toBe(true);
    expect(cardComfort(need(5) - 1, top, 5)).toBe(false);
    expect(cardComfort(need(5) - 1, top, 4)).toBe(true);
  });
});

describe('toolsBadge (the Map tools button)', () => {
  const name = (id: string) => ({ locate: 'My location', mark: 'Mark spot', scent: 'Scent cone' })[id] ?? id;
  test("the first hidden button's icon and how many more", () => {
    expect(toolsBadge(['locate', 'mark', 'scent'], name)).toEqual({ first: 'locate', extra: 2, aria: 'Map tools: My location and 2 more' });
  });
  test('just one behind it: its icon, no count', () => {
    expect(toolsBadge(['scent'], name)).toEqual({ first: 'scent', extra: 0, aria: 'Map tools: Scent cone' });
  });
  test('none behind it: no button', () => {
    expect(toolsBadge([], name).first).toBeUndefined();
  });
});

describe('MapPage wiring', () => {
  const page = readFileSync('src/views/MapPage.vue', 'utf8');
  test('the map buttons fit above the card or panel; the rest go behind More', () => {
    expect(page).toContain('const fit = t.length ? fitFabs(ids, Math.min(...t) - FAB_CLEAR_PX - fabsTop) : null;');
    expect(page).toContain('cardRoom.value = slot ? cardCap(slotBottom, fabsTop, ids.length, undefined, editing ? EDIT_FAB_SLOTS : undefined) : null;');
    expect(page).toContain('const optional = !settings.mapTurns && !mapTurned.value;');
    for (const id of ['layers', 'locate', 'mark', 'scent', 'compass']) expect(page).toContain(`v-show="fabOn('${id}')"`);
    expect(page).toContain('data-test="fab-tools" @click="onFabTools"');
    expect(page).toContain("choose<FabId>('Map tools', (fabFit.value?.more ?? []).map((id) => ({ text: fabWords(id), value: id, icon: fabIcon(id) })))");
    // never called "More" (the toolbar may use that word), and no bare three dots
    expect(page).not.toContain('<span class="fab-label">More</span>');
    expect(page).not.toContain('dots-horizontal');
    // laid out again whenever the panels change size, the window turns, or the compass comes and goes
    expect(page).toMatch(/cardOpen\.value = [^\n]+\n {2}fitControls\(\);/);
    expect(page).toContain("m.on('resize', fitControls);");
    expect(page).toContain('watch([fabIds, () => settings.mapTurns, mapTurned, () => !!spotAdjust.editing && !spotAdjust.editing.moving], () => void nextTick(fitControls));');
    // the watch reads the compass's computed at once: declared after it, or the map page fails to start
    expect(page.indexOf('watch([fabIds,')).toBeGreaterThan(page.indexOf('const showCompassRose = computed('));
  });
  test('every card is capped and scrolls inside (no 180 px floor that covers the buttons)', () => {
    expect(page).not.toContain('Math.max(180');
    expect(page).toMatch(/\.card-slot > \* \{\n {2}max-height: var\(--card-room, 70vh\);\n {2}box-sizing: border-box;\n {2}overflow-y: auto;/);
    expect(page).toContain(`class="bottom" data-toast-anchor :style="cardRoom ? { '--card-room': \`\${cardRoom}px\` } : undefined"`);
  });
  test('markers under the bars fade and take no taps, every frame while the map moves', () => {
    expect(page).toContain("m.on('move', queueFadeCovered);");
    expect(page).toContain("el.classList.toggle('under-ui', underOverlay(pin, over));");
    const css = readFileSync('src/map/markers.css', 'utf8');
    expect(css).toMatch(/\.maplibregl-marker\.under-ui > \* \{\n {2}opacity: 0\.3;/);
    expect(css).toMatch(/\.maplibregl-marker\.under-ui \*,?\s*\{?[^}]*pointer-events: none !important;/);
  });
});

describe('cards capped short', () => {
  test("the spot card's details scroll; its icon, ✕ and action row stay in sight", () => {
    const card = readFileSync('src/components/SpotCard.vue', 'utf8');
    expect(card).toContain('<div class="head-text" style="flex: 1; min-width: 0">');
    expect(card).toMatch(/\.spot-card:not\(\.adjusting\) > \.head > \.head-text \{\n {2}overflow-y: auto;/);
    expect(card).toMatch(/\.spot-acts,\n\.note \{\n {2}flex-shrink: 0;/);
  });
  test('"Which spot?": the list scrolls, the title and Cancel stay', () => {
    expect(readFileSync('src/components/SpotChooser.vue', 'utf8')).toMatch(/max-height: 40vh;\n {2}min-height: 0;/);
  });
});

test('the overlays are the pills one by one, not their row (which spans the width once it wraps on a 320 px phone)', () => {
  const page = readFileSync('src/views/MapPage.vue', 'utf8');
  expect(page).toContain("...(wrap?.querySelectorAll('.top > :not(.coord-row), .coord-row > *') ?? []),");
});

test('Edit and Move fit side by side on a 320 px phone (a shorter card)', () => {
  const card = readFileSync('src/components/SpotCard.vue', 'utf8');
  expect(card).toMatch(/\.pills \{\n {2}display: flex;\n {2}gap: 6px;/);
  expect(card).toContain('padding: 0 14px; /* Edit and Move side by side on a 320 px phone */');
});

describe('overlayBottom (the clear map under the search bar and the pills)', () => {
  test('under the lowest overlay, plus a gap; never above the search bar', () => {
    expect(overlayBottom([{ bottom: 80 }, { bottom: 205 }, { bottom: 150 }], 0)).toBe(211);
    expect(overlayBottom([{ bottom: 120 }], 40)).toBe(100);
    expect(overlayBottom([], 0)).toBe(100);
  });
  test('the map measures them (they were a fixed 100 px, before the coordinate and GPS pills)', () => {
    const page = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(page).toContain("return { left: 0, right, top: overlayBottom(tops, box.top), bottom };");
    expect(page).toMatch(/@media \(max-height: 700px\) \{\n {2}\.spot-editing \.coord-row \{\n {4}display: none;/);
  });
});

test('Measure on a 320 px phone: the map buttons fit above the credits chip too (no label under "USGS The National Map")', () => {
  const page = readFileSync('src/views/MapPage.vue', 'utf8');
  expect(page).toContain('const panelTops = bare.length && credit ? [...bare, Math.min(...bare) - CONTROLS_GAP - credit] : bare;');
  expect(page).toContain('new ResizeObserver(() => fitControls()).observe(creditCorner)');
  // 568 px tall: a 30 px chip above the panel leaves one slot fewer for the buttons
  const panelTop = 430, fabsTop = 153;
  expect(fitFabs(['a', 'b', 'c', 'd'], panelTop - 6 - 30 - FAB_CLEAR_PX - fabsTop).shown.length).toBeLessThan(fitFabs(['a', 'b', 'c', 'd'], panelTop - FAB_CLEAR_PX - fabsTop).shown.length);
});
