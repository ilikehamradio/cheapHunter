/** Moving a spot by its offset handle: pixel to lat/lon math, where the knob sits, and the drag (no map pan). */
import { distanceM } from '../../src/lib/geo';
import { KNOB_PX, knobDrag, metresPerPx, placeKnob, STEM_PX, unprojectOffset, type DragMap } from '../../src/map/moveHandle';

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
