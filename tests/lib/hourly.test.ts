// "Hour by hour", the recalibrating banner and the photos' freshness: the server's fields as words (made-up numbers).
import { chartsSupported, freshnessOf, hourlyFor, hourlyOf, hourSpan, recalibratingOf } from '../../src/lib/hourly';

const now = new Date(2026, 11, 30, 8, 40);
const at = (ts: string, o = {}) => ({ ts, pct: 14, low: 8, high: 21, usual: 9, ...o });
const raw = (hours: unknown[], o = {}) => ({ outcome: 'at least one deer on camera in the hour', source: 'model', source_text: 'From the forecast model: light.', confidence: 'fair', confidence_why: ['Few weeks.', 7, ''], hours, usual_days: 142, current_days: 10, changed: true, held: { held: 18, of: 22 }, ...o });

test('hours by day from this hour on, the highest led by its range, and what it stands on', () => {
  const h = hourlyOf(raw([at('2026-12-31T07:00:00', { pct: 30, low: 20, high: 41 }), at('2026-12-30T07:00:00'), at('2026-12-30T08:00:00'), at('2026-12-30T09:00:00', { pct: 0, low: 0, high: 0, usual: null })]), null, now)!;
  expect(h.days.map((d) => [d.date, d.hours.map((x) => x.hour)])).toEqual([['2026-12-30', [8, 9]], ['2026-12-31', [7]]]);
  expect(h.days[0].label).toMatch(/^Today · /);
  expect(h.days[1].top).toBe('Highest at 7–8 AM: likely 20 to 41%');
  expect(h.days[0].hours[1]).toMatchObject({ estimate: 'under 1%', usualText: 'not known' });   // never "0%": it isn't a certainty
  expect(h).toMatchObject({ model: true, why: ['Few weeks.'], usual: 'Usual is how often that hour had one all season.', facts: [['Season’s history', '142 days'], ['Current camera history', '10 days'], ['Conditions', 'Changed recently']], held: 'What happened landed in the likely range 18 of 22 times (each 4 hours of the day, in past weeks).' });
  expect(h.confidence!.label).toBe('Fair confidence');
});

test('junk is left out; a range rounded off its estimate takes it in; an older server says nothing; a note stands alone', () => {
  const h = hourlyOf(raw([null, 5, at('x'), at('2026-12-30T10:00:00', { pct: 140 }), at('2026-12-30T11:00:00', { low: 50, high: 20 }), at('2026-12-30T12:00:00', { pct: 0, low: 1, high: 2 })], { confidence: 'great', held: { held: 9, of: 2 }, current_days: 'x', changed: false, source: 'history', source_text: 4 }), 'Ignored.', now)!;
  expect(h.days[0].hours.map((x) => [x.hour, x.low, x.high])).toEqual([[12, 0, 2]]);
  expect(h).toMatchObject({ confidence: null, held: null, note: null, facts: [['Season’s history', '142 days'], ['Conditions', 'Steady']], model: false, source: 'From your history, not a prediction.' });
  for (const x of [undefined, null, 7, [], {}]) expect(hourlyOf(x, null, now)).toBeNull();
  expect(hourlyOf(null, 'Too few visits.', now)).toMatchObject({ days: [], note: 'Too few visits.' });
});

test('the property’s own hours; a skipped animal’s reason', () => {
  const fc = { animals: { buck: { hourly: raw([at('2026-12-30T10:00:00')]) } }, properties: [{ property_id: 2, animals: { buck: { hourly: null, hourly_note: 'Not here.' } } }], skipped: { doe: { hourly_note: 'Too few.' } } };
  expect(hourlyFor(fc, 'buck', undefined, now)!.days).toHaveLength(1);
  expect(hourlyFor(fc, 'buck', 2, now)!.note).toBe('Not here.');
  expect(hourlyFor(fc, 'buck', 3, now)).toBeNull();
  expect(hourlyFor(fc, 'doe', undefined, now)!.note).toBe('Too few.');
});

test('recalibrating and freshness in words; neither from an older server', () => {
  expect(recalibratingOf({ recalibrating: { text: 'Being recalibrated.', days_in: 3, days_needed: 14, until: '2026-12-31T00:00:00' } })).toEqual({ text: 'Being recalibrated.', progress: expect.stringMatching(/^Day 3 of 14, until about Dec 31/) });
  for (const x of [null, {}, { recalibrating: null }, { recalibrating: { days_in: 3 } }]) expect(recalibratingOf(x)).toBeNull();
  const f = { freshness: [{ property_id: 1, property: 'Home', cameras: 4, running: 3, watched_7d_pct: 92, last_photo: '2026-12-30T07:12:00', last_received: null }, { property_id: 2, property: 'Far', text: 'Quiet.' }, 'x', { property: 'No id' }] };
  const r = freshnessOf(f);
  expect(r.map((x) => x.name)).toEqual(['Home', 'Far']);
  expect(r[0].lines[0]).toBe('3 of 4 cameras running · watched 92% of the last 7 days');
  expect(r[0].lines[1]).toMatch(/^Last photo Dec 30.*7:12/);
  expect(r[1].lines).toEqual(['Quiet.']);
  expect(freshnessOf(f, 2)).toHaveLength(1);
  expect(freshnessOf({})).toEqual([]);
  expect([chartsSupported({}), chartsSupported(null), chartsSupported({ event_kinds: [] })]).toEqual([false, false, true]);
});

test('an hour’s name across noon and midnight', () => {
  expect([0, 6, 11, 12, 23].map(hourSpan)).toEqual(['12–1 AM', '6–7 AM', '11 AM–12 PM', '12–1 PM', '11 PM–12 AM']);
});
