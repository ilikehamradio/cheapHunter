/** The coming days, one line each: only real days with a real % become numbers, whatever a server sends. */
import { Preferences } from '@capacitor/preferences';
import { chanceLine, dayLines, dayOrder, inOrder, loadDayOrder, noDaysReason, setDayOrder, throughLine } from '../../src/lib/dayList';
import { normalizeForecast } from '../../src/lib/forecastServer';

const NOW = new Date(2026, 11, 26, 20, 0);
const day = (d: number, o: Record<string, unknown> = {}) => ({
  date: `2026-12-${d}`, start: `2026-12-${d}T07:00:00`, end: `2026-12-${d}T09:00:00`, pct: 24, margin: 15, low: 9, high: 39, rank: 1,
  basis: 'Deer came 7–9 AM on 7 of the last 28 days your cameras ran.', temp: 38, wind: 6, sky: 'Mostly cloudy', property_id: 1, property: 'West Fork', ...o,
});

test('a day in words: the day, its hours, the weather, the % with its margin, and what that means', () => {
  const [a] = dayLines([day(27, { start: '2026-12-27T06:30:00', end: '2026-12-27T08:30:00', pct: 35 })], NOW)!;
  expect(a).toMatchObject({ day: 'Sun, Dec 27', weather: '38°F · mostly cloudy · light wind', pct: 35, margin: 'give or take 15%', rank: 1, propertyId: 1, property: 'West Fork' });
  expect(a.time.replace(/\s/g, ' ')).toBe('6:30–8:30 AM');
  expect(a.opened).toBe('35%, give or take 15%. That means somewhere from 20% to 50%. Deer came 7–9 AM on 7 of the last 28 days your cameras ran.');
  // a margin wider than the %: said as sent, its ends kept inside 1 to 99
  const [b] = dayLines([day(27, { pct: 28, margin: 36, basis: null })], NOW)!;
  expect([b.margin, b.opened]).toEqual(['give or take 36%', '28%, give or take 36%. That means somewhere from 1% to 64%.']);
});

test('older servers: null, so the cards show; an empty list is a list', () => {
  for (const v of [undefined, null, 'x', 7, {}]) expect(dayLines(v, NOW)).toBeNull();
  expect(dayLines([], NOW)).toEqual([]);
});

test('junk never becomes a number: text, floats, out of range, no margin', () => {
  for (const pct of ['24', 0, 100, -3, 24.5, NaN, Infinity, null, undefined, {}, true]) {
    const [r] = dayLines([day(27, { pct })], NOW)!;
    expect(r).toMatchObject({ pct: null, margin: null, rank: null, opened: null });
  }
  for (const margin of ['15', 0, 99, -1, 2.5, null, undefined]) expect(dayLines([day(27, { margin })], NOW)![0]).toMatchObject({ pct: 24, margin: null });
  expect(dayLines([day(27, { temp: 'warm', wind: NaN, sky: {}, basis: 12, property: [], property_id: 'x' })], NOW)![0]).toMatchObject({ weather: null, opened: '24%, give or take 15%. That means somewhere from 9% to 39%.', property: null });
});

test('bad, double, past and too many days are left out; in date order, 7 at most; a bad end is 2 hours on', () => {
  const rows = dayLines([
    null, 'x', {}, { ...day(27), start: 'soon' }, { ...day(27), start: '2026-02-30T07:00:00' }, day(28, { date: '2026-12-29' }), day(26),
    day(31), day(30), day(30, { pct: 90 }), day(29, { end: null }), day(28, { end: '2026-12-28T01:00:00' }), day(27),
    ...[1, 2, 3, 4].map((d) => ({ ...day(27), date: `2027-01-0${d}`, start: `2027-01-0${d}T07:00:00`, end: `2027-01-0${d}T09:00:00` })),
  ], NOW)!;
  expect(rows.map((r) => r.date)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  expect(rows[3].pct).toBe(24);
  expect(rows.slice(1, 3).map((r) => r.end)).toEqual(['2026-12-28T09:00:00', '2026-12-29T09:00:00']);
});

test('best first: by rank, then date; shared ranks stay; bad ranks are worked out from the %; no % goes last', () => {
  const p = [20, 35, null, 35, 28];
  const mk = (rank: (i: number) => unknown) => dayLines(p.map((pct, i) => day(27 + i, { pct, rank: rank(i) })), NOW)!;
  for (const rows of [mk((i) => [4, 1, null, 1, 3][i]), mk(() => 'x'), mk(() => undefined)]) {
    expect(inOrder(rows, 'day').map((r) => r.date.slice(8))).toEqual(['27', '28', '29', '30', '31']);
    expect(inOrder(rows, 'best').map((r) => [r.date.slice(8), r.rank])).toEqual([['28', 1], ['30', 1], ['31', 3], ['27', 4], ['29', null]]);
  }
});

test('why there is no %, and the small print', () => {
  const none = dayLines([day(27, { pct: null })], NOW)!;
  expect(noDaysReason({ days_reason: 'No % yet: 5 days so far.' }, none)).toBe('No % yet: 5 days so far.');
  expect(noDaysReason({ days_reason: ['x'] as any }, none)).toMatch(/^No % for the coming days yet/);
  expect(noDaysReason({ days_reason: null }, dayLines([day(27)], NOW)!)).toBeNull();
  expect(throughLine('2026-12-26')).toBe('Counting photos through Dec 26.');
  for (const v of [null, '2026-02-30', 5, 'x']) expect(throughLine(v)).toBeNull();
  expect(['Any deer', 'Buck', 'Any animal', 'Otter', ''].map((n) => chanceLine(n).slice(11, 21))).toEqual(['a deer com', 'a buck com', 'an animal ', 'an otter c', 'an animal ']);
});

test('the order is remembered on the phone; junk or nothing saved: in day order', async () => {
  await Preferences.set({ key: 'forecastDayOrder', value: 'banana' });
  await loadDayOrder();
  expect(dayOrder.value).toBe('day');
  await setDayOrder('best');
  expect((await Preferences.get({ key: 'forecastDayOrder' })).value).toBe('best');
  await setDayOrder('day');
});

test('an animal seen too few times for hourly odds can be picked for its days, only with a real %', () => {
  const fc = normalizeForecast({ animals: {}, skipped: { doe: { name: 'Doe', days: [day(27)] }, elk: { name: 'Elk', days: [day(27, { pct: null })] }, fox: { name: 'Fox' }, cat: null } });
  expect(Object.keys(fc.animals)).toEqual(['doe']);
  expect(fc.animals.doe).toMatchObject({ name: 'Doe', windows: [], hours: [] });
});

test('the other half of the day in a line; nothing for null, junk or another day', () => {
  const o = { start: '2026-12-27T15:30:00', end: '2026-12-27T17:30:00', pct: 5, margin: 8 };
  const say = (other: unknown, more = {}) => dayLines([day(27, { other, ...more })], NOW)![0].other?.replace(/\s/g, ' ') ?? null;
  expect(say(o)).toBe('Evening, 3:30–5:30 PM: 5%, give or take 8%');
  expect(say({ ...o, start: '2026-12-27T06:30:00', end: '2026-12-27T08:30:00' }, { start: '2026-12-27T15:00:00', end: '2026-12-27T17:00:00' })).toBe('Morning, 6:30–8:30 AM: 5%, give or take 8%');
  for (const bad of [null, undefined, 'x', [], {}, { ...o, pct: '5' }, { ...o, margin: null }, { ...o, end: null }, { ...o, start: '2026-12-28T15:30:00', end: '2026-12-28T17:30:00' }]) expect(say(bad)).toBeNull();
});
