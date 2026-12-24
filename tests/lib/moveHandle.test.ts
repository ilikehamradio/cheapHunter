/** Moving a spot by its offset handle: pixel to lat/lon math, where the knob sits, and the drag (no map pan). */
import { readFileSync } from 'node:fs';
import { focusMaxZoom } from '../../src/lib/basemaps';
import { distanceM } from '../../src/lib/geo';
import {
  chipSide, EDGE_PX, edgeVelocity, KNOB_PX, knobDrag, metresPerPx, MOVE_ZOOM, PAN_MAX, PAN_MIN, placeKnob, STEM_PX, unprojectOffset, type DragMap,
} from '../../src/map/moveHandle';

const O: [number, number] = [-108.45, 33.3];

describe('unprojectOffset: screen pixels to longitude / latitude', () => {
  test.each([12, 15, 17, 19, 21])('zoom %i: 100 px east and 100 px south are 100 px of ground each way', (z) => {
    const mpp = metresPerPx(O[1], z);
    const east = unprojectOffset(O, 100, 0, z);
    expect(east[1]).toBeCloseTo(O[1], 6);
    expect(east[0]).toBeGreaterThan(O[0]);
    expect(distanceM(O, east) / (100 * mpp)).toBeCloseTo(1, 2);
    const south = unprojectOffset(O, 0, 100, z);
    expect(south[0]).toBeCloseTo(O[0], 7);
    expect(south[1]).toBeLessThan(O[1]);
    expect(distanceM(O, south) / (100 * mpp)).toBeCloseTo(1, 2);
  });
  test('MapLibre scale: about 0.075 m a pixel at zoom 20 here (78271.517 m at zoom 0 at the equator)', () => {
    expect(metresPerPx(0, 0)).toBeCloseTo(78271.517, 2);
    expect(metresPerPx(O[1], 20)).toBeCloseTo((78271.517 * Math.cos((O[1] * Math.PI) / 180)) / 2 ** 20, 6);
  });
  test('a turned map: with east at the top (bearing 90), dragging up moves the spot east', () => {
    const up = unprojectOffset(O, 0, -100, 18, 90);
    expect(up[1]).toBeCloseTo(O[1], 6);
    expect(up[0]).toBeGreaterThan(O[0]);
    const right = unprojectOffset(O, 100, 0, 18, 90); // screen right is then south
    expect(right[0]).toBeCloseTo(O[0], 6);
    expect(right[1]).toBeLessThan(O[1]);
  });
  test('no drag, no move; there and back again', () => {
    expect(unprojectOffset(O, 0, 0, 18)).toEqual(O);
    const there = unprojectOffset(O, 37, -21, 18, 30);
    const back = unprojectOffset(there, -37, 21, 18, 30);
    expect(back[0]).toBeCloseTo(O[0], 6);
    expect(back[1]).toBeCloseTo(O[1], 6);
  });
});

describe('placeKnob', () => {
  const room = { top: 100, bottom: 500, left: 0, right: 300 };
  test('below the spot when it fits, a stem away', () => {
    expect(placeKnob(150, 200, room)).toEqual({ side: 'below', knob: [150, 200 + STEM_PX] });
  });
  test('near the bottom (the card): above', () => {
    expect(placeKnob(150, 460, room).side).toBe('above');
  });
  test('no room above or below: to the side with more room', () => {
    const tight = { top: 100, bottom: 180, left: 0, right: 300 };
    expect(placeKnob(60, 140, tight).side).toBe('right');
    expect(placeKnob(250, 140, tight)).toEqual({ side: 'left', knob: [250 - STEM_PX, 140] });
  });
  test('the knob is a gloved-thumb target', () => expect(KNOB_PX).toBeGreaterThanOrEqual(48));
});

describe('knobDrag', () => {
  const ev = (type: string, x: number, y: number, pointerId = 1) => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
    Object.assign(e, { clientX: x, clientY: y, pointerId });
    return e;
  };
  function setup(pan = true) {
    let enabled = pan;
    const map: DragMap = {
      getZoom: () => 18,
      getBearing: () => 0,
      dragPan: { disable: vi.fn(() => (enabled = false)), enable: vi.fn(() => (enabled = true)), isEnabled: () => enabled },
    };
    let pos: [number, number] = [...O];
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const d = knobDrag({ map: () => map, pos: () => pos, setPos: (c) => (pos = c), onStart, onEnd });
    return { d, map, get pos() { return pos; }, onStart, onEnd, panOn: () => enabled };
  }
  test('the spot follows the pointer by the same offset; the map can\'t pan meanwhile, and can again after', () => {
    const s = setup();
    const down = ev('pointerdown', 100, 300);
    const stop = vi.spyOn(down, 'stopPropagation');
    s.d.down(down);
    expect(stop).toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(true);
    expect(s.panOn()).toBe(false);
    expect(s.onStart).toHaveBeenCalled();
    const mv = ev('pointermove', 140, 300);
    const stopMv = vi.spyOn(mv, 'stopPropagation');
    s.d.move(mv);
    expect(stopMv).toHaveBeenCalled();
    expect(s.pos).toEqual(unprojectOffset(O, 40, 0, 18));
    s.d.move(ev('pointermove', 140, 250));
    expect(s.pos).toEqual(unprojectOffset(O, 40, -50, 18)); // from the start, not step by step
    s.d.up(ev('pointerup', 140, 250));
    expect(s.panOn()).toBe(true);
    expect(s.onEnd).toHaveBeenCalled();
    expect(s.d.dragging()).toBe(false);
  });
  test('a map whose drag-pan was off stays off; another finger is ignored', () => {
    const s = setup(false);
    s.d.down(ev('pointerdown', 0, 0, 1));
    s.d.move(ev('pointermove', 50, 0, 2));
    expect(s.pos).toEqual(O);
    s.d.up(ev('pointerup', 0, 0, 1));
    expect(s.map.dragPan!.enable).not.toHaveBeenCalled();
  });
  test('a move with no drag going does nothing', () => {
    const s = setup();
    s.d.move(ev('pointermove', 50, 50));
    expect(s.pos).toEqual(O);
  });
});

describe('auto-pan near the edges', () => {
  const room = { top: 100, bottom: 500, left: 0, right: 300 };
  test('edge zones: nothing inside, slow at the zone border, fastest at the edge (and past it)', () => {
    expect(edgeVelocity(150, 300, room)).toEqual([0, 0]);
    expect(edgeVelocity(150, 500 - EDGE_PX, room)).toEqual([0, PAN_MIN]); // at the zone's inner border
    expect(edgeVelocity(150, 500, room)).toEqual([0, PAN_MAX]);
    expect(edgeVelocity(150, 540, room)).toEqual([0, PAN_MAX]); // past it: capped
    expect(edgeVelocity(10, 300, room)[0]).toBeLessThan(0); // left: scrolls left
    expect(edgeVelocity(150, 110, room)[1]).toBeLessThan(0); // under the search bar: up
    const corner = edgeVelocity(295, 495, room);
    expect(corner[0]).toBeGreaterThan(0);
    expect(corner[1]).toBeGreaterThan(0);
  });
  test('the ramp: faster the deeper into the zone', () => {
    const speeds = [0, 12, 24, 36, 48].map((d) => edgeVelocity(150, 500 - EDGE_PX + d, room)[1]);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeGreaterThan(speeds[i - 1]);
    expect(speeds[2]).toBeCloseTo((PAN_MIN + PAN_MAX) / 2, 5);
  });

  function setup() {
    const frames: ((t: number) => void)[] = [];
    let scrolled: [number, number] = [0, 0];
    const map: DragMap = {
      getZoom: () => 18,
      getBearing: () => 0,
      getContainer: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) }),
      panBy: vi.fn((o: [number, number]) => (scrolled = [scrolled[0] + o[0], scrolled[1] + o[1]])),
    };
    let pos: [number, number] = [...O];
    const d = knobDrag({
      map: () => map,
      pos: () => pos,
      setPos: (c) => (pos = c),
      room: () => room,
      raf: (cb) => frames.push(cb),
      cancelRaf: vi.fn(),
    });
    const tick = (t: number) => frames.splice(0).forEach((f) => f(t));
    const ev = (type: string, x: number, y: number) =>
      Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId: 1 }) as PointerEvent;
    return { d, map, frames, tick, ev, get pos() { return pos; }, get scrolled() { return scrolled; } };
  }
  test('held at the bottom edge: the map scrolls by speed × real time, and the spot keeps its offset under the finger', () => {
    const s = setup();
    s.d.down(s.ev('pointerdown', 150, 300));
    s.d.move(s.ev('pointermove', 150, 500)); // the knob at the bottom edge: full speed down
    expect(s.d.panning()).toBe(true);
    s.tick(1000); // first frame: starts the clock
    expect(s.scrolled).toEqual([0, 0]);
    s.tick(1100); // 0.1 s later
    expect(s.scrolled[1]).toBeCloseTo(PAN_MAX * 0.1, 6);
    s.tick(1116.7); // a 16.7 ms frame
    expect(s.scrolled[1]).toBeCloseTo(PAN_MAX * 0.1167, 6);
    // the spot: start + finger travel (200 px) + scroll, so the knob and spot keep their offset
    expect(s.pos).toEqual(unprojectOffset(O, 0, 200 + s.scrolled[1], 18));
  });
  test('stops when the finger leaves the zone, and on release', () => {
    const s = setup();
    s.d.down(s.ev('pointerdown', 150, 300));
    s.d.move(s.ev('pointermove', 150, 490));
    s.tick(0);
    s.tick(50);
    s.d.move(s.ev('pointermove', 150, 400)); // back out of the zone
    expect(s.d.panning()).toBe(false);
    const before = s.scrolled[1];
    s.tick(100);
    expect(s.scrolled[1]).toBe(before);
    s.d.move(s.ev('pointermove', 150, 499));
    expect(s.d.panning()).toBe(true);
    s.d.up(s.ev('pointerup', 150, 499));
    expect(s.d.dragging()).toBe(false);
    expect(s.d.panning()).toBe(false);
    s.tick(200);
    s.tick(300);
    expect(s.map.panBy).toHaveBeenCalledTimes(1); // only the one frame while it was in the zone
  });
  test('a knob that starts in a zone doesn\'t pan until the finger moves toward that edge', () => {
    const s = setup();
    s.d.down(s.ev('pointerdown', 150, 480));
    s.d.move(s.ev('pointermove', 152, 478)); // a wobble, slightly up
    expect(s.d.panning()).toBe(false);
    s.d.move(s.ev('pointermove', 152, 490));
    expect(s.d.panning()).toBe(true);
  });
});

test('auto-pan watches the spot too: with the spot a stem above the knob, it pans before the spot slides under the search bar', () => {
  const room = { top: 100, bottom: 500, left: 0, right: 300 };
  const frames: ((t: number) => void)[] = [];
  const map: DragMap = {
    getZoom: () => 18, getBearing: () => 0,
    getContainer: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) }),
    panBy: vi.fn(),
  };
  const d = knobDrag({ map: () => map, pos: () => O, setPos: () => {}, room: () => room, spotOffset: () => [0, -STEM_PX], raf: (cb) => frames.push(cb) });
  const ev = (type: string, x: number, y: number) => Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId: 1 }) as PointerEvent;
  d.down(ev('pointerdown', 150, 400));
  d.move(ev('pointermove', 150, 200)); // the knob is well inside, but the spot (y 124) is in the top zone
  expect(d.panning()).toBe(true);
  frames.splice(0).forEach((f) => f(0));
  frames.splice(0).forEach((f) => f(100));
  expect((map.panBy as ReturnType<typeof vi.fn>).mock.calls[0][0][1]).toBeLessThan(0); // scrolling up
});

describe('move zoom', () => {
  test('moving zooms to 17: one level past Show on map (tiles at most 4x enlarged), about half a meter a pixel', () => {
    expect(MOVE_ZOOM).toBe(17);
    expect(MOVE_ZOOM).toBe(focusMaxZoom('topo') + 1);
    expect(metresPerPx(O[1], MOVE_ZOOM)).toBeGreaterThan(0.4);
    expect(metresPerPx(O[1], MOVE_ZOOM)).toBeLessThan(0.6);
    // a 1 px nudge of the knob is under a meter on the ground, and the offset math holds at this zoom
    expect(distanceM(O, unprojectOffset(O, 1, 0, MOVE_ZOOM))).toBeLessThan(1);
    expect(distanceM(O, unprojectOffset(O, 0, 200, MOVE_ZOOM)) / (200 * metresPerPx(O[1], MOVE_ZOOM))).toBeCloseTo(1, 2);
  });
  test('auto-pan at 17: the fastest edge pan is a few hundred meters a second at most, never a jump', () => {
    const [vx] = edgeVelocity(0, 400, { top: 100, bottom: 700, left: 0, right: 360 });
    expect(Math.abs(vx)).toBeLessThanOrEqual(PAN_MAX);
    expect(Math.abs(vx) * metresPerPx(O[1], MOVE_ZOOM)).toBeLessThan(200);
  });
  test('the main map and the spot page both use it, and never zoom past it to move', () => {
    const map = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(map).toContain('const zoom = spotAdjust.editing?.moving ? MOVE_ZOOM :');
    expect(map).not.toMatch(/MOVE_ZOOM = 19/);
    const mini = readFileSync('src/components/FacingMiniMap.vue', 'utf8');
    expect(mini).toContain('Math.min(MOVE_ZOOM,');
    expect(mini).not.toContain('MOVE_MAX_ZOOM');
  });
});

describe('chipSide (the "moved 12 ft" chip)', () => {
  const room = { top: 100, bottom: 450, left: 8, right: 290 };
  test('beside the spot: away from it', () => {
    expect(chipSide(100, 'left', room)).toBe('left');
    expect(chipSide(250, 'right', room)).toBe('right');
  });
  test('below or above: toward the middle, so it never runs under the map buttons on the right', () => {
    expect(chipSide(200, 'below', room)).toBe('left');
    expect(chipSide(100, 'above', room)).toBe('right');
  });
});
