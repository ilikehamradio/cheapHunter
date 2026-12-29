/** What the cameras saw, as plain counts: junk never becomes a number, a time or "no camera". */
import { Preferences } from '@capacitor/preferences';
import { bestFirst, canRank, chartDays, chartSummary, dayOrder, hasFacts, hourLines, lastDaylight, loadDayOrder, middayLine, moonOf, moonShape, movingTitle, noCounts, nothingSeen, partLines, setDayOrder, throughLine, timesTitle, weatherLines, weekLines } from '../../src/lib/deerTimes';
import { normalizeForecast } from '../../src/lib/forecastServer';

const plain = (s: string | null | undefined) => s?.replace(/\s/g, ' ');
const part = (o: Record<string, unknown> = {}) => ({ start: '2026-12-27T06:30:00', end: '2026-12-27T08:30:00', hits: 7, days: 18, pct: 39, low: 20, high: 55, basis: 'Deer came on 7 of the 18 days.', trend: 'steady', trend_basis: null, property_id: 1, property: 'West Fork', ...o }) as any;
const eve = (o = {}) => part({ start: '2026-12-27T15:00:00', end: '2026-12-27T17:00:00', hits: 1, trend: 'down', trend_basis: '1 of the last 18 evenings, 12 of 21 before that.', ...o });

test('the share is the count’s own, the most often first; the range and the trend’s count only behind the row', () => {
  const [a, b] = partLines({ evening: eve(), midday: null, morning: part({ pct: 44 }) });
  expect([a.name, plain(a.time), a.share, a.count, a.trend]).toEqual(['Morning', '6:30–8:30 AM', 39, '7 of 18 mornings', null]);
  expect(a.behind).toEqual(['Deer came on 7 of the 18 days.', 'It could be anywhere from 20% to 55% over the long run.']);
  expect([b.share, b.count, b.trend, b.behind[1]]).toEqual([6, '1 of 18 evenings', 'down', '1 of the last 18 evenings, 12 of 21 before that.']);
  expect(partLines({ morning: part({ hits: 0 }), evening: eve({ hits: 18 }) }).map((p) => p.share)).toEqual([100, 0]);
});

test('a count that makes no sense leaves its row out; midday is a line of its own, never a %', () => {
  for (const o of [{ hits: 19 }, { hits: '7' }, { hits: -1 }, { days: 0 }, { days: null }, { hits: 1.5 }, { start: 'x' }, { end: '2026-12-27T06:00:00' }]) expect(partLines({ morning: part(o) })).toEqual([]);
  for (const v of [undefined, null, 'x', 5, { morning: 'x' }]) expect(partLines(v as any)).toEqual([]);
  expect(partLines({ morning: part({ low: 60, high: 20, basis: {} }) })[0].behind).toEqual([]);
  expect(partLines({ midday: part() } as any)).toEqual([]);
  expect(middayLine({ midday: part({ hits: 4 }) }, 'Any deer')).toBe('Midday: deer on 4 of 18 days');
  for (const m of [null, 'x', part({ hits: 19 })]) expect(middayLine({ midday: m } as any)).toBeNull();
});

test('older servers have no odds: the cards; new ones say why there is no count', () => {
  expect([undefined, {}, { odds: null }, { odds: [] }, { odds: 'x' }].map((a) => hasFacts(a as any))).toEqual([false, false, false, false, false]);
  expect(hasFacts({ odds: { morning: null, midday: null, evening: null } })).toBe(true);
  expect(noCounts({ odds_reason: 'No count yet: 5 days.' })).toBe('No count yet: 5 days.');
  expect(noCounts({ odds_reason: 7 as any })).toMatch(/^Not enough days/);
});

const r = (d: string, visits: unknown = [], running: unknown = [[0, 24]], o = {}) => ({ date: `2026-12-${d}`, light_start: `2026-12-${d}T06:25:00`, light_end: `2026-12-${d}T17:05:00`, running, visits, ...o });
const v = (d: string, t: string, daylight?: unknown) => ({ ts: `2026-12-${d}T${t}:00`, daylight, property_id: 1 });

test('the chart: newest first, daylight and night, close visits on lines of their own, each day in words', () => {
  const c = chartDays([r('22'), r('23', [v('23', '06:38', true), v('23', '06:45', true), v('23', '07:00', true), v('23', '23:24', false)])], 'Any deer')!;
  expect(c.map((d) => d.label)).toEqual(['Wed 23', 'Tue 22']);
  expect(c[0].dots.map((d) => [d.lane, d.day])).toEqual([[0, true], [-1, true], [1, true], [0, false]]);
  expect(plain(c[0].said)).toBe('Wed, Dec 23: 4 deer visits, 3 in daylight (6:38 AM, 6:45 AM, 7:00 AM)');
  expect(c[1].said).toBe('Tue, Dec 22: no deer seen');
  expect(chartSummary(c, 'Any deer')).toBe('4 deer visits in the last 14 days, 3 of them in daylight.');
  // no daylight flag: from the day's own light
  expect(chartDays([r('23', [v('23', '07:00'), v('23', '05:00', 'yes')])])![0].dots.map((d) => d.day)).toEqual([false, true]);
});

test('no camera only when none ran all day; part of a day is hatched, but never the newest day’s last hours', () => {
  const c = chartDays([r('26', [], [[0, 17]]), r('25', [], []), r('24', [], [[0, 6], [14, 24]]), r('23', [], 'x'), r('22', [], [['a', 2]]), r('21', [v('21', '07:00', true)], [])], 'Buck')!;
  expect(c.map((d) => d.none)).toEqual([false, true, false, false, false, false]);
  expect(c.map((d) => d.off.map((x) => [x.left, Math.round(x.width)]))).toEqual([[], [], [[25, 33]], [], [], [[0, 100]]]);
  expect(c[1].said).toBe('Fri, Dec 25: no camera running');
  expect(c[2].said).toBe('Thu, Dec 24: no buck seen, a camera ran only part of the day');
});

test('nothing sent (a share key without the season log, an older server): no chart; nothing seen: said so', () => {
  for (const x of [undefined, null, [], 'x', [null, {}, { date: 'soon' }, { date: '2026-02-30' }]]) expect(chartDays(x)).toBeNull();
  expect(nothingSeen(chartDays([r('26'), r('25', [], [])])!, 'Any deer')).toBe('No deer on the cameras in the last 14 days.');
  expect(nothingSeen(chartDays([r('26', [], [])])!)).toBe('No camera ran in the last 14 days.');
  const c = chartDays([r('23', [null, 'x', { ts: 'x' }, v('24', '07:00')]), r('23', [v('23', '07:00')])])!;
  expect([c.length, c[0].dots.length]).toEqual([1, 0]);
  expect(plain(lastDaylight({ ts: '2026-12-23T06:38:00', property_id: 1 }))).toBe('Wed, Dec 23, 6:38 AM');
  for (const x of [null, undefined, {}, { ts: 5 }, 'x']) expect(lastDaylight(x)).toBeNull();
});

test('the coming days: weather, wind and light, in order; junk left out field by field', () => {
  const d = (n: string, o = {}) => ({ date: `2026-12-${n}`, light_start: `2026-12-${n}T06:25:00`, light_end: `2026-12-${n}T17:05:00`, temp_low: 31, temp_high: 40, sky: 'Cloudy', wind_mph: 5, wind_dir: 'NW', flag: null, ...o });
  const w = weekLines([d('28', { temp_low: null, temp_high: 36, wind_mph: 0 }), d('27'), d('27', { sky: 'Rain' }), d('26'), null, d('29', { temp_low: 'x', temp_high: {}, sky: 4, wind_mph: '5', light_end: 'x' }), d('30', { temp_low: -5, wind_dir: 'up' }), d('31', { wind_mph: null })], new Date(2026, 11, 27, 9));
  expect(w.map((x) => [x.date.slice(8), x.weather])).toEqual([['27', '31–40°F · cloudy · wind NW 5 mph'], ['28', '36°F · cloudy · calm'], ['29', null], ['30', '-5 to 40°F · cloudy · wind 5 mph'], ['31', '31–40°F · cloudy']]);
  expect([plain(w[0].light), w[2].light]).toEqual(['6:25 AM – 5:05 PM', null]);
  expect(weekLines('x')).toEqual([]);
  expect(throughLine('2026-12-26')).toBe('Counted from photos through Dec 26.');
  expect([throughLine(null), throughLine('2026-02-30')]).toEqual([null, null]);
});

test('titles, and an animal seen too few times for hourly odds still has its counts', () => {
  expect([movingTitle('Any deer'), movingTitle('Turkey'), timesTitle('Buck'), timesTitle('Any animal')]).toEqual(['When deer are moving · Any deer', 'When animals are moving · Turkey', 'Buck times, last 14 days', 'Animal times, last 14 days']);
  const fc = normalizeForecast({ animals: {}, skipped: { doe: { name: 'Doe', odds: { morning: part() } }, elk: { name: 'Elk', odds: { morning: null } }, fox: { name: 'Fox' }, cat: null } });
  expect(Object.keys(fc.animals)).toEqual(['doe']);
});

test('deer by hour: daylight hours only, counts as sent, the busiest stand out; nothing sent or all junk: null', () => {
  const h = (hour: unknown, hits: unknown, days: unknown = 20) => ({ hour, hits, days });
  const rows = hourLines([h(5, 9), h(6, 4), h(7, 5), h(8, 1, 1), h(8, 9), h(9, 21), h(10, '3'), h(11, 0), null, 'x'], [6.4, 12])!;
  expect(rows.map((r) => [r.label, r.count, r.top])).toEqual([['6 AM', '4 of 20 days', false], ['7 AM', '5 of 20 days', false], ['8 AM', '1 of 1 day', true], ['9 AM', 'no camera', false], ['10 AM', 'no camera', false], ['11 AM', '0 of 20 days', false]]);
  // close counts can't be told apart: both stand out
  expect(hourLines([h(6, 5), h(7, 6), h(8, 2)], [6, 9])!.map((r) => [Math.round(r.bar), r.top])).toEqual([[83, true], [100, true], [33, false]]);
  expect(hourLines([h(7, 0)], [6, 9])!.some((r) => r.top)).toBe(false);
  expect(hourLines([h(7, 1)], null)).toHaveLength(12);
  for (const v of [undefined, null, [], 'x', [h(24, 1), h(7, 1, 0)], [h(3, 1)]]) expect(hourLines(v, [6, 9])).toBeNull();
});

test('an opened day’s weather by hour and moon, from the hours the server sends; junk left out', () => {
  const at = (t: string, o = {}) => ({ ts: `2026-12-27T${t}:00:00`, temp_f: 30.4, cloud_pct: 90, precip_in: 0, wind_mph: 5.2, wind_dir: 'NW', moon: 'Waning gibbous', ...o });
  const hours = [at('05'), at('06'), at('07', { wind_dir: null }), at('08', { temp_f: 'x', wind_mph: null }), { ts: 'x' }, null, { ...at('07'), ts: '2026-12-28T07:00:00' }];
  expect(weatherLines(hours, '2026-12-27', [6.4, 9]).map((w) => [w.label, w.temp, w.sky, w.wind])).toEqual([['6 AM', '30°F', 'cloudy', 'NW 5 mph'], ['7 AM', '30°F', 'cloudy', '5 mph']]);
  expect([moonOf(hours, '2026-12-27'), moonOf(hours, '2026-12-30'), moonOf([at('06', { moon: 0.5 })], '2026-12-27'), moonOf('x', 'y')]).toEqual(['waning gibbous', null, null, null]);
  expect(weatherLines(undefined, '2026-12-27', null)).toEqual([]);
});

test('best first: by rank, then date, days without one last; junk ranks are none; nothing apart: no day stands out', () => {
  const now = new Date(2026, 11, 27, 9);
  const days = (...ranks: unknown[]) => weekLines(ranks.map((rank, i) => ({ date: `2026-12-${27 + i}`, ...(rank === undefined ? {} : { rank }) })), now);
  const order = (...ranks: unknown[]) => bestFirst(days(...ranks))?.map((r) => [r.date.slice(8), r.rank]) ?? null;
  expect(order(3, 1, 1, null, 4)).toEqual([['28', 1], ['29', 1], ['27', 3], ['31', 4], ['30', null]]);
  expect(order('1', 2, -1, 5, 1.5)).toEqual([['28', 1], ['30', 2], ['27', null], ['29', null], ['31', null]]); // the best day over or junk: from 1 again
  for (const r of [[null, null], [2, 2, 2], ['x', {}, NaN], [1, null, null], []]) expect(order(...r)).toBeNull();
  expect([canRank(days(1, 2)), canRank(days(null, null)), canRank(days(undefined, undefined)), canRank(days(1))]).toEqual([true, true, false, false]);
});

test('the order is remembered; anything else saved means by day', async () => {
  await Preferences.set({ key: 'forecastDayOrder', value: 'banana' });
  await loadDayOrder();
  expect(dayOrder.value).toBe('day');
  await setDayOrder('best');
  expect((await Preferences.get({ key: 'forecastDayOrder' })).value).toBe('best');
  await setDayOrder('day');
});

test('the chart’s moon: the phase in the day’s words, and marks only for times on that day', () => {
  const m = (o: object) => chartDays([r('23', [], [[0, 24]], { moon: o })])![0];
  const d = m({ phase: 'Full', overhead: '2026-12-23T00:30:00', underfoot: '2026-12-23T12:00:00', rise: null, set: null });
  expect(d.moon!.marks.map((x) => [Math.round(x.left), x.over])).toEqual([[2, true], [50, false]]);
  expect(d.said).toBe('Wed, Dec 23: no animal seen, full moon');
  expect(m({ phase: 'Waning gibbous', overhead: '2026-12-24T00:30:00', underfoot: 'x' }).moon).toEqual({ phase: 'Waning gibbous', marks: [] });
  for (const x of [undefined, null, 'x', {}, { phase: 5 }]) expect(m(x as object).moon).toBeUndefined();
});

test('the moon’s shape: none lit when new, nothing for an unknown phase, waxing lit on the right, waning on the left', () => {
  expect([moonShape('New'), moonShape('blue'), moonShape(null)]).toEqual(['', null, null]);
  expect(moonShape('Waxing crescent')).toBe('M6 1A5 5 0 0 1 6 11A2.6 5 0 0 0 6 1Z');
  expect(moonShape('Waning crescent')).toBe('M6 1A5 5 0 0 0 6 11A2.6 5 0 0 1 6 1Z');
  expect(new Set(['Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full', 'Waning gibbous', 'Last quarter', 'Waning crescent'].map(moonShape)).size).toBe(7);
});

test('a coming day’s best time and moon times: only sensible ones on that day', () => {
  const w = (o: object) => weekLines([{ date: '2026-12-28', ...o }], new Date(2026, 11, 27, 9))[0];
  const a = w({ best: { start: '2026-12-28T06:21:00', end: '2026-12-28T08:00:00' }, moon: { phase: 'Full', overhead: '2026-12-28T05:17:00', underfoot: '2026-12-28T17:40:00', rise: null, set: '2026-12-28T11:08:00' } });
  expect([plain(a.best), a.moon!.map(plain)]).toEqual(['6:21–8:00 AM', ['Overhead 5:17 AM, underfoot 5:40 PM', 'Sets 11:08 AM']]);
  expect(plain(w({ best: { start: '2026-12-28T11:00:00', end: '2026-12-28T13:00:00' } }).best)).toBe('11:00 AM–1:00 PM');
  for (const o of [{}, { best: null, moon: null }, { best: { start: '2026-12-28T08:00:00', end: '2026-12-28T06:00:00' }, moon: 'x' }, { best: { start: '2026-12-29T06:00:00', end: '2026-12-29T08:00:00' }, moon: { rise: '2026-12-29T06:00:00' } }]) {
    expect([w(o).best, w(o).moon]).toEqual([undefined, undefined]);
  }
});
