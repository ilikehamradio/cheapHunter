// Newer forecast servers (the accuracy work): p is null for an hour or best sit until the server's own check finds
// its percentages reliable; ratio (times usual) and q (the web app's color band) still rank and describe them.
import * as mod from '../../src/lib/forecastServer';
import { bestWindows, dayRows, gridHourLabel, noPctLabel, sitRange, normalizeForecast, pctPending, sitPct, sitWords } from '../../src/lib/forecastServer';

const fc = normalizeForecast({
  status: 'ok',
  hours: [],
  animals: {
    deer_all: {
      name: 'Any deer', usual: 0.1, usual_sit: 0.16, show_pct: false, pct_note: 'Not enough checked data yet for a percentage.',
      windows: [
        { start: '2026-11-02T06:00:00', end: '2026-11-02T08:00:00', p: null, pct: null, ratio: 1.6 },
        { start: '2026-11-01T16:00:00', end: '2026-11-01T18:00:00', p: null, pct: null, ratio: 2.4 },
        { start: '2026-11-01T10:00:00', end: '2026-11-01T12:00:00', p: null },            // no ratio either: dropped
      ],
      hours: [
        { ts: '2026-11-01T06:00:00', p: null, ratio: 2.1, q: 5, heat: 'hot' },
        { ts: '2026-11-01T07:00:00', p: null, ratio: 0.7, q: 2, heat: 'cold' },
        { ts: '2026-11-01T08:00:00', p: null, heat: 'usual' },                           // nothing to rank: dropped
      ],
    },
  },
});

test('windows without a percentage are kept, ranked by how they compare with usual', () => {
  const ws = bestWindows(fc, 'deer_all');
  expect(ws.map((w) => w.ratio)).toEqual([2.4, 1.6]);
  expect(sitWords(ws[0].p, 0.1, null, ws[0].ratio).odds).toBe('2 times better than usual');
  expect(sitPct(ws[0].p)).toBe('');
});

test('the grid keeps hours without a percentage, and their words say no number', () => {
  const rows = dayRows(fc.animals.deer_all.hours);
  expect(rows[0].hours.map((h) => [h.ratio, h.q])).toEqual([[2.1, 5], [0.7, 2]]);
  const said = gridHourLabel('2026-11-01', rows[0].hours[1], { usual: 0.1, wx: { ts: 'x', shooting_light: true } });
  expect(said).not.toMatch(/%/);
  expect(said).toContain('Slow: a bit worse than usual.');
  // FM13: the server's band leads, so an hour 1.6 times usual reads "Good time" here as on the web
  const good = gridHourLabel('2026-11-01', { hour: 9, p: null, ratio: 1.6, q: 4, heat: 'warm' }, { usual: 0.1, wx: { ts: 'x', shooting_light: true } });
  expect(good).toContain('Good time: better than usual.');
});

test('a server ratio wins over working one out, with a percentage when there is one', () => {
  const said = gridHourLabel('2026-11-01', { hour: 6, p: 0.3, ratio: 2.5, q: 5, heat: 'hot' }, { usual: 0.1, wx: { ts: 'x', shooting_light: true } });
  expect(said).toMatch(/about 30%/);
  expect(sitWords(0.4, 0.1, null, 1.2).odds).toBe(sitWords(1.2 * (1 - 0.9 * 0.9), 0.1).odds);
});

test("a best sit shows the server's own percentage, the same number as the web app", () => {
  const { windowPct } = mod;
  expect(windowPct({ p: 0.4077, pct: 41 })).toBe(41);
  expect(windowPct({ p: null, pct: null })).toBeNull();          // no reliable percentage yet
  expect(windowPct({ p: 0.996 })).toBe(99);                      // an older server: from p, capped
});

test("how often it was right: the server's note, hidden without enough checked data", () => {
  const { accuracyNote } = mod;
  const note = 'Checked against your last 9 weeks of photos: the sits it rated best had a deer visit 35% of the time, against 21% for a usual sit.';
  expect(accuracyNote({ show_pct: true, accuracy_note: note })).toBe(note);
  expect(accuracyNote({ show_pct: false, accuracy_note: note })).toBeNull();
  expect(accuracyNote({ show_pct: true, accuracy_note: null })).toBeNull();
  expect(accuracyNote(undefined)).toBeNull();
});

test('no percentage yet: the server says why (checking, or not enough data)', () => {
  const { pctNote } = mod;
  const checking = 'Checking the forecast against your photos… (about 1 min). The percentages show once it\'s done; better or worse than usual already works.';
  expect(pctNote({ show_pct: false, pct_note: checking })).toBe(checking);
  expect(pctNote({ show_pct: true, pct_note: null })).toBeNull();
  expect(pctNote({ pct_note: undefined } as any)).toBeNull();          // an older server
});

test("pctPending: the server's first check still running (self_check.pending or its Checking… note), not too little data", () => {
  expect(pctPending({ self_check: { pending: true } }, { pct_note: null })).toBe(true);
  expect(pctPending(null, { pct_note: 'Checking the forecast against your photos… (about 1 min).' })).toBe(true);
  expect(pctPending({ self_check: { pending: false } }, { pct_note: 'Not enough data yet for a percentage.' })).toBe(false);
  expect(pctPending(undefined, undefined)).toBe(false);
});

test('noPctLabel: the real reason a sit has no %, from pct_reason or an older server\'s note', () => {
  expect(noPctLabel(null, { pct_reason: 'not_reliable', pct_note: 'x' })).toBe('Not reliable yet');
  expect(noPctLabel(null, { pct_reason: 'more_weeks', pct_note: 'x' })).toBe('More weeks needed');
  expect(noPctLabel(null, { pct_reason: 'part', pct_note: 'x' })).toBe('All cameras only');
  expect(noPctLabel({ self_check: { pending: true } } as any, { pct_note: null })).toBe('Checking…');
  expect(noPctLabel(null, { pct_note: "Not enough data yet for a percentage for this animal: … weren't reliable enough." })).toBe('Not reliable yet');
  expect(noPctLabel(null, { pct_note: 'Not enough data yet for a percentage: …' })).toBe('More weeks needed');
});

test('no location: the real cause first, never "Not reliable yet" or "Checking…"', async () => {
  const { locationMissing, pctNote } = await import('../../src/lib/forecastServer');
  expect(noPctLabel(null, { pct_reason: 'no_location', pct_note: 'x' })).toBe('Location needed');
  expect(noPctLabel({ self_check: { pending: true } } as any, { pct_reason: 'no_location', pct_note: 'x' })).toBe('Location needed');
  expect(pctNote({ show_pct: false, pct_reason: 'no_location', pct_note: 'Set your cameras…' })).toBeNull();   // the banner says it
  expect(locationMissing({ location_missing: true } as any)).toBe(true);
  expect(locationMissing({ location_missing: false, properties: [{ location_set: false }] } as any)).toBe(false);
  expect(locationMissing({ properties: [{ property_id: 1, name: 'A', location_set: false }] } as any)).toBe(true);   // an older server
  expect(locationMissing({ properties: [] } as any)).toBe(false);
  expect(locationMissing(null)).toBe(false);
  // F10: an animal's pct_reason no_location shows the banner even when the server sends no location_missing; junk is ignored
  expect(locationMissing({ animals: { deer_all: { pct_reason: 'no_location' } } } as any)).toBe(true);
  expect(locationMissing({ properties: [], animals: { deer_all: { pct_reason: 'more_weeks' } } } as any)).toBe(false);
  expect(locationMissing({ animals: { a: null, b: 7, c: 'no_location' } } as any)).toBe(false);
  expect(locationMissing({ animals: null, properties: null } as any)).toBe(false);
  expect(locationMissing({ animals: 'x', properties: [null] } as any)).toBe(false);
});

test("sitRange: the server's honest range for a sit, or null", () => {
  expect(sitRange({ pct_low: 15, pct_high: 43 })).toBe('about 15–43%');
  expect(sitRange({ pct_low: null, pct_high: null })).toBeNull();
  expect(sitRange({})).toBeNull();
});

test('M3/L5/L6: windowPct takes only a whole 1..99 (or an older server\'s p in 0..1); recordNote only text', async () => {
  const { windowPct, recordNote } = await import('../../src/lib/forecastServer');
  expect(windowPct({ pct: 49, p: 0.2 } as any)).toBe(49);
  for (const pct of [0, 100, 150, -3, 53.7, NaN, Infinity, '49', null, {}]) expect(windowPct({ pct, p: 0.4 } as any)).toBeNull();
  expect(windowPct({ p: 0.49 } as any)).toBe(49);                 // no pct field at all: from p, the same as the web app
  expect(windowPct({ p: 0.001 } as any)).toBe(1);
  for (const p of [-0.1, 1.5, NaN, '0.4', null, undefined]) expect(windowPct({ p } as any)).toBeNull();
  expect(recordNote({ record_basis: '  Seen on 4 of the 12 past days  ', record_reason: 'x' } as any)).toBe('Seen on 4 of the 12 past days');
  expect(recordNote({ record_basis: { a: 1 }, record_reason: 'Only 2 past days' } as any)).toBe('Only 2 past days');
  for (const v of [null, undefined, 42, {}, [], '   ']) expect(recordNote({ record_basis: v, record_reason: v } as any)).toBeNull();
});

test('last 4 weeks: recentNote, throughLabel, recordPeriod, windowReason, fit_hint (junk never shows)', async () => {
  const { recentNote, throughLabel, recordPeriod, windowReason, normalizeForecast } = await import('../../src/lib/forecastServer');
  const r = (through: unknown, extra = {}) => ({ record_period: 'recent', record_through: through, record_hits: 14, record_sits: 28, ...extra }) as any;
  expect(recentNote([r('2026-12-19')])).toBe('The day counts are what your cameras saw in the last 4 weeks, through Dec 19, not the chance for next week: a week has often turned out about 2 days higher or lower.');
  expect(recentNote([r('2026-12-19'), r('2026-12-12')])).toContain('through Dec 12–Dec 19,');
  expect(recentNote([r('2026-02-30')])).toContain('in the last 4 weeks, not the chance');
  expect(recentNote([r(42)])).not.toMatch(/through|NaN|undefined/);
  expect(recentNote([{ record_period: 'season', record_hits: 4, record_sits: 12 } as any])).toBeNull();
  expect(recentNote([r('2026-12-19', { record_hits: null })])).toBeNull();
  expect(recentNote([{ record_hits: 4, record_sits: 12 } as any])).toBeNull();   // an older server
  expect(recentNote([])).toBeNull();
  expect(recentNote([r('2026-12-19')])).not.toMatch(/\d+%|chance of/);
  for (const d of ['2026-13-01', '19 Dec', '', null, undefined, {}]) expect(throughLabel(d)).toBeNull();
  expect(throughLabel('2026-01-05')).toBe('Jan 5');
  expect([recordPeriod({ record_period: 'recent' }), recordPeriod({ record_period: 'season' }), recordPeriod({ record_period: 'x' } as any), recordPeriod({})]).toEqual(['recent', 'season', null, null]);
  expect([windowReason({ pct_reason: 'no_location' }), windowReason({ pct_reason: 'bogus' } as any), windowReason({ pct_reason: null }), windowReason({})]).toEqual(['no_location', undefined, undefined, undefined]);
  const base = { animals: {}, hours: [], fit_note: 'Checked through Nov 9.' };
  expect(normalizeForecast({ ...base, fit_hint: '  If you took that camera down,   log it.  ' }).fit_hint).toBe('If you took that camera down, log it.');
  for (const h of [42, {}, '   ', null]) expect(normalizeForecast({ ...base, fit_hint: h }).fit_hint).toBeNull();   // the field stays: the server takes "Took the camera down"
});
