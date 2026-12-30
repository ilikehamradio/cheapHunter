// "Activity charts": the server's counts as bars, squares and words (made-up numbers).
import { activityOf, scaleTop } from '../../src/lib/activityStats';

const day = (n: number) => Array.from({ length: 24 }, () => n);
const base = (o = {}) => ({
  from: '2026-10-05', to: '2026-10-26', animal: 'buck', name: 'Buck', clock: [{ hour: 6, hit: 14, watched: 170, pct: 8, low: 5, high: 12 }, { hour: 7, hit: 2, watched: 10, pct: null }, { hour: 8, hit: 0, watched: 60, pct: 0, low: 1, high: 2 }],
  heatmap: [{ start: '2026-10-05', hits: [7, 1, 0], watched: day(7) }, { start: '2026-10-26', hits: [], watched: [1] }], days: [{ date: '2026-10-05', visits: 0, hit_hours: 0, watched_hours: 24 }, { date: '2026-10-07', visits: 3, hit_hours: 2, watched_hours: 20 }],
  weeks: [{ start: '2026-10-05', visits: 3, hit_hours: 2, watched_hours: 100, pct: 2, low: 1, high: 4 }, { start: '2026-10-19', visits: 0, hit_hours: 0, watched_hours: 9, pct: null }],
  sample: { watched_hours: 109, hit_hours: 2, visits: 3, days: 3, confidence: 'limited' }, ...o,
});

test('an hour nobody watched, one with too few hours, and one with none seen are three different things', () => {
  const c = activityOf(base())!.clock;
  expect(c).toHaveLength(24);
  expect(c[5]).toMatchObject({ value: null, none: 'unwatched', says: 'No camera watched then.' });
  expect(c[6]).toMatchObject({ value: 8, low: 5, high: 12, says: '8% of the hours, likely 5 to 12%. 14 of 170 watched hours.' });
  expect(c[7]).toMatchObject({ value: null, none: 'few', says: '2 of 10 watched hours: too few to say.' });
  expect(c[8]).toMatchObject({ value: 0, low: 0, high: 2 });
  expect(c[8].none).toBeUndefined();
});

test('the heatmap: newest first, a missing week is an unwatched week, hotter with more sightings', () => {
  const h = activityOf(base())!.heat;
  expect(h.map((w) => w.start)).toEqual(['2026-10-26', '2026-10-19', '2026-10-12', '2026-10-05']);
  expect(h[3].cells.slice(0, 3).map((c) => c.level)).toEqual([4, 1, 0]);
  expect(h[1].cells.every((c) => c.level === null)).toBe(true);
  expect(h[0].cells[0].says).toBe('Sightings on 0 of 1 day with a camera active during this hour (0%)');
  const week = activityOf(base({ heatmap: [{ start: '2026-10-05', hits: [1, 2, 3, 4, 2], watched: [4, 4, 4, 4, 3] }] }))!.heat[0];
  expect(week.cells.slice(0, 5).map((c) => c.level)).toEqual([1, 2, 3, 4, 3]);
  expect(week.cells[4].says).toBe('Sightings on 2 of 3 days with a camera active during this hour (67%)');
});

test('days and weeks: gaps filled in as not watched, none seen is a 0', () => {
  const a = activityOf(base())!;
  expect(a.days.map((d) => d.value)).toEqual([0, null, 3]);
  expect(a.days[1].none).toBe('unwatched');
  expect(a.weeks.map((w) => w.none)).toEqual([undefined, 'unwatched', 'few']);
});

test('a change is marked on its day and its week, and listed newest first; junk changes are not', () => {
  const a = activityOf(base({ changes: [{ date: '2026-10-07T09:00:00', text: 'Creek was moved' }, { date: '2026-10-26T01:00:00', text: 'Feeder on' }, { date: 'x', text: 'no' }, { date: '2026-10-07' }, null] }))!;
  expect(a.days.map((d) => d.changes!.length)).toEqual([0, 0, 1]);
  expect(a.weeks[0].changes![0]).toMatch(/Oct 7.*: Creek was moved/);
  expect(a.heat[0].changes).toHaveLength(1);
  expect(a.changes.map((c) => c.text)).toEqual(['Feeder on', 'Creek was moved']);
});

test('cameras by how often, unwatched last; a site of one camera isn’t a site; a missing range is left out', () => {
  const a = activityOf(base({
    cameras: [{ camera: 'c3', name: 'Off', watched_hours: 0, pct: null }, { camera: 'c1', name: 'Creek', watched_hours: 500, hit_hours: 20, pct: 4 }, { camera: 'c2', watched_hours: 900, hit_hours: 90, pct: 10, low: 8, high: 13, visits: 80, photos: 1200, photos_per_visit: 3.24, night_pct: 62 }, {}],
    spots: [{ key: 'v', name: 'Creek and c2', cameras: ['c1', 'c2'], watched_hours: 900, hit_hours: 100, pct: 11 }, { key: 'c3', name: 'Off', cameras: ['c3'] }],
  }))!;
  expect(a.cameras.map((c) => [c.name, c.share, c.range])).toEqual([['c2', '10%', '8 to 13%'], ['Creek', '4%', null], ['Off', 'Not watched', null]]);
  expect(a.cameras[0].extra).toBe('1,200 photos · 3.2 a visit · 62% at night');
  expect(a.spots.map((s) => s.key)).toEqual(['v']);
  expect(a.spots[0].more).toBeNull();
});

test('not an answer: null; an almost empty one still reads', () => {
  for (const x of [null, undefined, 7, 'x', [], {}, { clock: 1, heatmap: [] }]) expect(activityOf(x)).toBeNull();
  const a = activityOf({ clock: [], heatmap: [] })!;
  expect(a).toMatchObject({ watched: 0, animal: 'deer_all', animals: [{ key: 'deer_all', name: 'Any deer' }], days: [], weeks: [], confidence: null });
});

test('a long history keeps its newest weeks; the scale is round', () => {
  const start = new Date(2020, 0, 6);
  const weeks = Array.from({ length: 300 }, (_, i) => ({ start: new Date(Date.UTC(start.getFullYear(), 0, 6 + 7 * i)).toISOString().slice(0, 10), hits: [], watched: day(7) }));
  const h = activityOf(base({ heatmap: weeks }))!.heat;
  expect(h).toHaveLength(160);
  expect(h[0].start).toBe(weeks[299].start);
  const b = (value: number, high?: number) => [{ key: 'a', label: '', says: '', cells: [], value, high }];
  expect([scaleTop([], 2), scaleTop(b(3), 2), scaleTop(b(8, 37), 10), scaleTop(b(61), 10), scaleTop(b(100), 10)]).toEqual([2, 4, 40, 80, 100]);
});
