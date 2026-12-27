// Teach, one photo at a time: the order its animals are asked about, two boxes on one animal, taps on overlapping
// boxes, and what the server sends turned into something safe to use.
import { normalizeBoxes, type Crop } from '../../src/server/teach';
import { areaOf, arrange, drawn, hit, nextOf, outline } from '../../src/server/teachPhoto';
import { leftCount } from '../../src/server/cols';

const crop = (id: number, label = ''): Crop => ({ id, photo: 9, guess: 'doe', sure: 60, camera: 'Ridge', ts: '', label });
const at = (id: number, x: number, o: { w?: number; same?: number[]; label?: string } = {}) => ({ crop: crop(id, o.label), box: { x, y: 0.2, w: o.w ?? 0.1, h: 0.2 }, same: o.same ?? [] });
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

describe('the animals of one photo', () => {
  test('the one the server picked comes first, then left to right', () => {
    const { items, n } = arrange([at(1, 0.8), at(2, 0.1), at(3, 0.5), at(4, 0.3)], 3);
    expect(items.map((c) => c.id)).toEqual([3, 2, 4, 1]);
    expect(items.map((c) => c.k)).toEqual([1, 2, 3, 4]);
    expect(n).toBe(4);
  });
  test('two boxes on one animal are one animal, asked once; after "Not an animal" the other box is asked', () => {
    const { items, n } = arrange([at(1, 0.1, { same: [2] }), at(2, 0.11), at(3, 0.6)], 1);
    expect([n, items.map((c) => c.k)]).toEqual([2, [1, 1, 2]]);
    Object.assign(items[0], { done: true, label: 'doe' });
    expect(nextOf(items)?.id).toBe(3);
    items[0].label = 'none';
    expect(nextOf(items)?.id).toBe(2);
    expect(drawn(items, null).map((c) => c.id).sort()).toEqual([2, 3]);
  });
  test('already labeled ones aren’t asked; all done: nothing next', () => {
    const { items } = arrange([at(1, 0.1, { label: 'buck' }), at(2, 0.5)], 1);
    expect(nextOf(items)?.id).toBe(2);
    items[1].done = true;
    expect(nextOf(items)).toBeNull();
    expect(nextOf([])).toBeNull();
  });
  test('a tap: the smallest box under it, one just beside a tiny box, or nothing', () => {
    const { items } = arrange([at(1, 0.1, { w: 0.6 }), at(2, 0.3), at(3, 0.95, { w: 0.005 })], 1);
    const tap = (x: number, y: number) => hit(items, WHOLE, x, y, 1000, 500)?.id ?? null;
    expect(tap(350, 150)).toBe(2);
    expect(tap(600, 150)).toBe(1);
    expect(tap(970, 150)).toBe(3);
    expect(tap(500, 450)).toBeNull();
  });
  test('outlines follow the part of the photo the picture shows, and never leave it', () => {
    const o = outline({ x: 0.5, y: 0.5, w: 0.25, h: 0.25 }, { x: 0.25, y: 0.5, w: 0.5, h: 0.5 });
    expect(o).toEqual({ left: 'max(3px, calc(50.000% - 6px))', top: 'max(3px, calc(0.000% - 6px))', right: 'max(3px, calc(0.000% - 6px))', bottom: 'max(3px, calc(50.000% - 6px))' });
  });
  test('the area header: junk is no area', () => {
    expect(areaOf('0.1,0.2,0.5,0.5')).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
    for (const x of [undefined, null, '', ' ', 'a,b,c,d', '0,0,0,1', '0,0,1', '0,0,1,-1', 7]) expect(areaOf(x)).toBeNull();
  });
});

describe('boxes from the server', () => {
  const c = (o: object) => ({ det_id: 1, photo_id: 9, guess: 'doe', x: 0.1, y: 0.1, w: 0.2, h: 0.2, ...o });
  test.each([undefined, null, 'x', [], {}, { crops: 'x' }, { crops: [null, 3, {}] }])('junk %j: nothing to ask', (raw) => {
    expect(normalizeBoxes(raw)).toEqual({ asked: false, boxes: [] });
  });
  test('an older server sends animals with no places; a box with junk places is left out', () => {
    expect(normalizeBoxes({ crops: [c({ x: undefined })] })).toEqual({ asked: true, boxes: [] });
    const r = normalizeBoxes({ crops: [c({}), c({ det_id: 2, w: 0 }), c({ det_id: 3, x: 'left' }), c({ det_id: 4, x: 0.9, w: 0.5 }), c({ det_id: 5, same: [1, 'x', null] })] });
    expect(r.boxes.map((b) => b.crop.id)).toEqual([1, 5]);
    expect(r.boxes[1].same).toEqual([1]);
  });
});

describe('two columns', () => {
  test('sections split in order, as even as they come', () => {
    expect(leftCount([4, 4])).toBe(1);
    expect(leftCount([1, 1, 1, 1, 8])).toBe(4);
    expect(leftCount([9, 1, 1])).toBe(1);
    expect(leftCount([5])).toBe(1);
    expect(leftCount([])).toBe(0);
    expect(leftCount([NaN, -3, 2])).toBe(2);
  });
});
