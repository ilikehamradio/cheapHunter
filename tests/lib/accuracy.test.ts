// "Cameras and accuracy": the server's coverage and check as words and positions; junk is left out, never shown.
import { checksOf, coverageOf, dayChanceOf, logOf, setupChangedNote } from '../../src/lib/accuracy';
import { beatLine, changesOf, day, factorsLine, factorsOf, placesLine, placesOf, slotsOf, weatherLine, weeksLine, weeksOf } from '../../src/lib/accuracyParts';
import { cameraEventsSupported, EVENT_KINDS, eventKinds } from '../../src/lib/forecastServer';
import { savedWords, visitKinds, visitProblem, whenAsked } from '../../src/lib/visitLog';

// These fixtures describe October 2026. Only mock Date; the year of the
// test runner must not change the expected labels or replace real timers.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 15, 12));
});
afterEach(() => vi.useRealTimers());

test('date labels show the year after New Year, but not in the current year', () => {
  const october = new Date(2026, 9, 10, 6).getTime();
  const january = new Date(2027, 0, 1, 6).getTime();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
  expect(day(october)).toBe('Oct 10');
  expect(day(january)).toBe('Jan 1, 2027');
  vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
  expect(day(october)).toBe('Oct 10, 2026');
  expect(day(january)).toBe('Jan 1');
});

export const COVERAGE = {
  from: '2026-10-01T00:00:00', to: '2026-10-11T00:00:00', gap_hours: 72,
  cameras: [
    { camera: 'c1', name: 'Creek', property_id: 1, state: 'quiet', state_text: 'Nothing since Oct 6: it may be off, or nothing came by', photos: 1200, first_photo: '2026-10-01T00:05:00', last_photo: '2026-10-06T00:00:00', last_received: '2026-10-07T09:00:00', hours: 120, covered_pct: 50, animal_hours: 30, segments: [{ start: '2026-10-01T00:00:00', end: '2026-10-06T00:00:00', hours: 120 }], gaps: [{ start: '2026-10-06T00:00:00', end: '2026-10-11T00:00:00', hours: 120, why: 'unknown' }], events: [{ ts: '2026-10-03T00:00:00', kind: 'moved' }, { ts: 'junk', kind: 'moved' }, { ts: '2026-10-03T00:00:00', kind: 'exploded' }] },
    { camera: 'c2', name: '', property_id: 1, state: 'off', segments: [{ start: 'x', end: 'y' }], gaps: [{ start: '2026-10-06T00:00:00', end: '2026-10-08T00:00:00', hours: 48, why: 'off' }] },
    null, { name: 'no id' },
  ],
  properties: [{ property_id: 1, name: 'Home', hours: 200, covered_pct: 83, bridged_hours: 80, segments: [], gaps: [] }],
  feeders: [{ property_id: 1, changed_at: '2026-10-05T12:00:00', enabled: true, times: ['06:30', 'junk'] }, { property_id: 1, changed_at: null, enabled: false, times: null }],
};
const group = {
  name: 'Any deer', show_pct: false, pct_note: 'No % yet.', weeks: 9, model: { feats: ['block', 'light', 'novel'], half_life_days: 14 },
  scores: { brier: 0.1389, bss: 0.05, log_loss: 0.46, auc: 0.594, n: 1382, visits: 228 }, honest: { brier: 0.1416, bss: 0.031, low: -0.07, high: 0.14, weeks: 9 },
  baselines: { season: 0.1461, recent: 0.1532, clock: 0.1469 }, calibration: [{ from: 0.1, to: 0.2, n: 500, said: 0.15, seen: 0.14 }, { from: 0.2, to: 0.3, n: 0, said: 0.25, seen: 0.2 }],
  recent: { weeks: 2, said: 0.35, seen: 0.14, ok: false }, issued: null, day: { daylight: { tested_days: 75, said: 0.77, seen: 0.68 } },
};
export const CHECK = { issued_min_days: 7, animals: { buck: { name: 'Buck', honest: null }, deer_all: group } };

test('a camera: where it ran on the shared timeline, what is not known, and what was logged', () => {
  const c = coverageOf(COVERAGE)!;
  expect(c.cameras.map((x) => [x.name, x.state, x.tone])).toEqual([['Creek', 'Silent', 'wait'], ['c2', 'Stopped', 'off']]);
  expect(c.cameras[0].bars).toEqual([{ left: 0, width: 50, off: false }]);
  expect(c.cameras[0].marks).toHaveLength(1);
  expect(c.cameras[0].marks[0].left).toBe(20);
  expect(c.cameras[0].gaps[0].label).toMatch(/to now \(5 days\)/);
  expect(c.cameras[0].stoppedAt).toEqual(new Date(2026, 9, 6));
  expect(c.cameras[1].bars).toEqual([{ left: 50, width: expect.closeTo(20), off: true }]);
  expect(c.cameras[1].stoppedAt).toBeNull();
  expect(c.properties[0].text).toContain('80 of them only by another camera');
  expect(c.feeders.map((f) => f.text)).toEqual([expect.stringMatching(/^On: 6:30/), 'Off']);
  expect(c.properties[0].marks).toHaveLength(1);
});

test('another year is said; a short history shows its hours; the feeder before its first change', () => {
  const old = coverageOf({ ...COVERAGE, from: '2019-10-01T00:00:00', feeders: [{ property_id: 1, changed_at: '', enabled: true, times: [] }] })!;
  expect(old.ticks[0].label).toContain('2019');
  expect(old.feeders[0].when).toBe('Before that');
  const short = coverageOf({ ...COVERAGE, from: '2026-10-10T18:00:00' })!;
  expect(short.ticks).toHaveLength(2);
  expect(short.ticks[0].label).toMatch(/6/);
});

test('no cameras, and answers that are not one', () => {
  expect(coverageOf({ from: null, to: '2026-10-11T00:00:00', cameras: [], properties: [], feeders: [] })).toMatchObject({ cameras: [], ticks: [] });
  for (const bad of [null, 'x', [], {}, { cameras: 'x' }]) expect(coverageOf(bad)).toBeNull();
});

test('the check says it could be luck when its range reaches below zero, and never claims more', () => {
  const [a, buck] = checksOf(CHECK)!;
  expect([a.key, buck.key]).toEqual(['deer_all', 'buck']);
  expect(a.tone).toBe('even');
  expect(a.verdict).toMatch(/could be luck/);
  expect(a.lately).toMatch(/said 35% for a sit and 14%/);
  expect(a.against.map((x) => x.diff)).toEqual(['−3%', 'compared to this', '+5%', '+1%']);
  expect(a.calibration).toHaveLength(1);
  expect(a.kept.text).toBe('0 of 7 days checked so far. The first score shows after 7.');
  expect(a.details[0][1]).toBe('time of day, light');
  expect(buck.verdict).toMatch(/^Not checked yet/);
  const say = (h: object) => checksOf({ animals: { x: { ...group, honest: { ...group.honest, ...h } } } })![0];
  expect(say({ bss: 0.1, low: 0.02 })).toMatchObject({ tone: 'good', verdict: expect.stringMatching(/^Better than the season’s average: 10% less error over 9 weeks of your photos\.$/) });
  expect(say({ bss: -0.02, low: -0.1 }).verdict).toMatch(/^No better/);
  // never "better" full stop over a table where a plain guess wins
  const lost = checksOf({ animals: { x: { ...group, honest: { ...group.honest, brier: 0.095, bss: 0.05, low: 0.01 }, baselines: { season: 0.1, recent: 0.09, clock: 0.088 } } } })![0];
  expect(lost).toMatchObject({ tone: 'even', verdict: expect.stringMatching(/But simply going by the time of day did better still\.$/) });
  expect(checksOf(null)).toBeNull();
});

test('the forecasts it gave: a score once there are enough days', () => {
  const kept = checksOf({ animals: { deer_all: { ...group, issued: { days: 9, said: 0.2, seen: 0.15, calibration: group.calibration, day: { n: 9, said: 0.6, seen: 0.5 } } } } })![0].kept;
  expect(kept).toMatchObject({ enough: true, text: 'Over 9 days it said 20% an hour on average, and 15% of the hours had a visit.' });
  expect(kept.day).toContain('it said 60%, and deer came on 50% of 9 days');
});

test('the chance for a day: the forecast and the count apart; nonsense left out', () => {
  const x = { pct: 56, low: 45, high: 66, hits: 10, days: 21, property: 'Home', check: { tested_days: 75, said: 0.77, seen: 0.68 } };
  const d = dayChanceOf({ daylight: x, all_day: { ...x, pct: 200 } })!;
  expect(d.rows).toHaveLength(1);
  expect(d.rows[0]).toMatchObject({ pct: 56, range: 'likely 45 to 66%', seen: 'Observed on 10 of the last 21 days with full coverage' });
  expect(dayChanceOf(undefined)).toBeNull();
  expect(dayChanceOf({ daylight: null, all_day: null })).toBeNull();
  expect(dayChanceOf({ daylight: null, all_day: null }, 'Mixed up.')).toEqual({ rows: [], note: 'Mixed up.' });
  expect(setupChangedNote({ text: 'A camera was moved.' })).toBe('A camera was moved.');
  expect(setupChangedNote(null)).toBeNull();
});

test('the log, newest first, with a deleted camera by its id', () => {
  const l = logOf([{ refill_id: 1, ts: '2026-10-01T08:00:00', camera: 'gone', kind: 'off', note: '' }, { refill_id: 2, ts: '2026-10-02T08:00:00', camera: null, kind: 'card', note: 'n' }, { ts: 'x' }], () => undefined);
  expect(l.map((x) => [x.id, x.what, x.where, x.note])).toEqual([[2, 'Pulled the card', null, 'n'], [1, 'Stopped', 'gone', null]]);
});

test('camera events in the visit form: only on a server that takes them, each about one camera', () => {
  expect(visitKinds(true).map((k) => k.value)).toEqual(['card', 'refill', 'check', 'removed', 'other']);
  expect(visitKinds(true, true).map((k) => k.value)).toEqual(expect.arrayContaining(['off', 'on', 'moved', 'installed']));
  expect(cameraEventsSupported({ setup_changed: null })).toBe(true);
  expect(cameraEventsSupported({ fit_hint: null })).toBe(false);
  for (const k of ['off', 'on', 'moved', 'installed'] as const) expect(visitProblem('p:1', new Date(), new Date(), k)).toBe('Pick the one camera it’s about.');
  expect(visitProblem('c:a', new Date(), new Date(), 'off')).toBeNull();
  expect(whenAsked('off').ask).toBe('When did it stop?');
  expect(savedWords('off', 'Creek')).toBe('Saved: Creek stopped. The forecast updates shortly.');
  expect(savedWords('card', 'Creek')).toBe('Saved: you were at Creek. The forecast updates shortly.');
});

// ---------------------------------------------------------------- the newer server's parts

const rel = { outages: 2, off_hours: 48, unknown_hours: 120, longest_gap_hours: 120, photos_per_day: 23.4, last_30d_pct: 71, delay_hours: 0.4, delay_p90_hours: 2.2 };
const withRel = (o: object = {}, r: object = {}) => coverageOf({ ...COVERAGE, cameras: [{ ...COVERAGE.cameras[0], delivery: 'live', reliability: { ...rel, ...r }, ...o }] })!.cameras[0];
const fact = (c: { facts: [string, string][] }, k: string) => c.facts.find((f) => f[0] === k)?.[1];

test('how reliable a camera is, in words; an older server keeps its plain numbers', () => {
  const c = withRel({ last_import: { at: '2026-10-07T09:00:00', photos: 212, text: '212 photos from a card' }, imports: [{ at: '2026-10-07T09:00:00', photos: 3, first: '2026-10-01T00:00:00', last: '2026-10-06T00:00:00' }, { at: 'x' }, null, { at: '2026-10-05T09:00:00' }] });
  expect(fact(c, 'Gaps')).toBe('2, the longest 5 days');
  expect(fact(c, 'Photos a day')).toBe('about 23');
  expect(fact(c, 'Last 30 days')).toBe('71%');
  expect(fact(c, 'How photos arrive')).toBe('Live: usually within 1 hour, almost always within 3 hours');
  expect(fact(c, 'Last import')).toMatch(/^212 photos from a card, Oct 7/);
  expect(c.imports).toEqual([{ when: expect.stringContaining('Oct 7'), text: '3 photos', span: 'taken Oct 1 to Oct 6' }]);
  expect(c.more.map((x) => x[0])).toEqual(expect.arrayContaining(['Hours off, as logged', 'Hours not known']));
  expect(fact(withRel({ delivery: 'batches' }, { delay_hours: 216 }), 'How photos arrive')).toBe('In batches: usually 9 days after they’re taken');
  expect(fact(withRel({ delivery: 'late' }, { delay_hours: 9 }), 'How photos arrive')).toBe('Late: usually 9 hours after they’re taken');
  expect(fact(withRel({ delivery: 'live' }, { delay_hours: null }), 'How photos arrive')).toBe('Live');
  expect(fact(withRel({ last_import: null }, { outages: 0, photos_per_day: 0.4 }), 'Gaps')).toBe('None');
  // junk inside is left out, not shown
  const junk = withRel({ delivery: 7, last_import: 'x', imports: 'x' }, { outages: 'x', photos_per_day: null, last_30d_pct: 900, longest_gap_hours: 'x' });
  expect(junk.facts.map((f) => f[0])).toEqual(['Last photo', 'Time it ran']);
  const old = coverageOf(COVERAGE)!;
  expect(old.cameras[0].more).toEqual([]);
  expect(old.cameras[0].facts.map((f) => f[0])).toContain('Hours it ran');
  expect([old.spots, old.changes]).toEqual([null, []]);
});

test('the new states and why hours are not known; a logged card stops the question', () => {
  expect(withRel({ state: 'signal' })).toMatchObject({ state: 'No signal', tone: 'wait', down: true, asks: false, stoppedAt: new Date(2026, 9, 6) });
  expect(withRel({ state: 'waiting', events: [] }).asks).toBe(true);
  expect(withRel({ state: 'waiting', events: [{ ts: '2026-10-08T00:00:00', kind: 'awaiting' }] }).asks).toBe(false);
  const g = { start: '2026-10-06T00:00:00', end: '2026-10-08T00:00:00', hours: 48 };
  expect(withRel({ gaps: [{ ...g, why: 'card' }, { ...g, why: 'signal' }, { ...g, why: 'new' }] }).gaps.map((x) => x.why)).toEqual(['Not known: its card isn’t in yet', 'Not known: it had no signal', 'Not known: off, or nothing came by']);
});

test('spots: which cameras, how fresh, hours one covered for another; junk spots left out', () => {
  const s = coverageOf({ ...COVERAGE, spots: [{ key: 'a', name: '', property_id: 1, cameras: ['c1', 'gone', 5], hours: 200, covered_pct: 83, bridged_hours: 12, last_photo: '2026-10-10T06:00:00', state: 'running', segments: [], gaps: [] }, { key: 'b', cameras: [] }, null, 'x'] })!.spots!;
  expect(s).toHaveLength(1);
  expect(s[0]).toMatchObject({ name: 'Creek and gone', cameras: ['Creek', 'gone'], state: 'Running' });
  expect(s[0].watched).toBe('Watched 200 hours, 83% of the time. For 12 hours of them, one camera covered while another was silent.');
  expect(s[0].fresh).toMatch(/^Newest photo Oct 10, 6:00/);
});

const wk = (start: string, o: object = {}) => ({ start, said: 0.2, seen: 0.1, hours: 100, error: 0.1, usual_error: 0.12, ...o });
test('week by week: kept in order, a week nobody watched stays empty, changes sit in their week', () => {
  const ws = weeksOf([wk('2026-10-19'), wk('2026-10-05', { error: 0.2 }), wk('2026-10-12', { hours: 0 }), wk('x'), wk('2026-10-26', { said: 4 }), null, wk('2026-11-02', { error: null })]);
  expect(ws.map((w) => w.label)).toEqual(['Oct 5', 'Oct 19', 'Nov 2']);
  const cs = changesOf([{ date: '2026-10-21T08:00:00', text: 'Creek was moved' }, { date: '2026-10-12', text: 'The feeder went on' }, { date: '2020-01-01', text: 'Old' }, { date: 'x', text: 'y' }, { date: '2026-10-21' }]);
  const s = slotsOf(ws, cs);
  expect([s.count, s.slots.map((x) => x.at)]).toEqual([5, [0, 2, 4]]);                      // a clock change in between moves nothing
  expect(s.slots[1].changes.map((c) => c.text)).toEqual(['Creek was moved']);
  expect(s.loose).toEqual([{ at: 1, changes: [expect.objectContaining({ text: 'The feeder went on' })] }]);
  expect(weeksLine(ws)).toBe('The last 3 weeks checked: it said 20% an hour, and 10% of 300 hours had a visit.');
  expect(beatLine(ws)).toBe('It was closer than the season’s average in 1 of 2 weeks.');
  expect([slotsOf([]).count, weeksLine([]), beatLine([])]).toEqual([0, '', null]);
  const many = weeksOf(Array.from({ length: 40 }, (_, i) => wk(new Date(Date.UTC(2026, 0, 5 + 7 * i)).toISOString().slice(0, 10))));
  expect(slotsOf(many).slots).toHaveLength(26);
});

test('camera by camera: more, less or as it said, never from too few hours or a broken range', () => {
  const p = (camera: string, said: number, seen: number, low: unknown, high: unknown) => ({ camera, name: camera, hours: 100, said, seen, low, high });
  const ps = placesOf([p('A', 0.2, 0.2, 0.1, 0.3), p('B', 0.1, 0.3, 0.2, 0.4), p('C', 0.5, 0.3, 0.2, 0.4), p('D', 0.1, 0.3, null, null), p('E', 0.1, 0.3, 0.5, 0.6), { camera: 'F' }, null]);
  expect(ps.map((x) => [x.key, x.tone])).toEqual([['B', 'more'], ['C', 'less'], ['A', 'ok'], ['D', 'unknown'], ['E', 'unknown']]);
  expect(placesLine(ps, 'camera')).toBe('It did as it said at 1 of 3 cameras. More visits than it said at B. Fewer visits than it said at C.');
  expect(placesLine(ps.filter((x) => x.tone === 'ok'), 'camera')).toBe('It did as it said at A.');
  expect(placesLine([], 'spot')).toBe('Too few hours yet to tell spot from spot.');
});

test('what was tested: the verdict first, no numbers without data, an unknown verdict is “not clear”', () => {
  const fs = factorsOf([{ key: 'm', name: 'Moon phase', verdict: 'no_help', change_pct: 1.24, better_weeks: 3, weeks: 9 }, { key: 't', name: 'Temperature', verdict: 'helps', change_pct: -4, in_use: true, better_weeks: 8, weeks: 9, text: 'Better in 8 of 9 weeks.' }, { key: 's', name: 'Snow', verdict: 'no_data', change_pct: 5 }, { key: 'q', name: 'Q', verdict: 'maybe' }, { verdict: 'helps' }]);
  expect(fs.map((f) => [f.name, f.word, f.inUse, f.much, f.weeks])).toEqual([
    ['Temperature', 'Helps', true, '4% less error with it', null], ['Moon phase', 'Doesn’t help', false, '1.2% more error with it', '3 of 9'], ['Q', 'Not clear', false, null, null], ['Snow', 'No data yet', false, null, null],
  ]);
  expect(factorsLine(fs)).toBe('What helps: temperature. No help so far: moon phase.');
  expect(factorsLine([])).toBe('Nothing tried has clearly helped yet.');
  expect(weatherLine({ as_forecast_hours: 0, as_recorded_hours: 10 })).toMatch(/^Weather was tested as measured afterward for 10 hours/);
  expect([weatherLine(null), weatherLine({ as_forecast_hours: 0, as_recorded_hours: 0 })]).toEqual([null, null]);
});

test('drift is said once and leads the summary; the older note stands in without it', () => {
  const one = (o: object) => checksOf({ animals: { deer_all: { ...group, ...o } } })![0];
  expect(one({ drift: { state: 'drifting', text: 'It says too much lately.' } })).toMatchObject({ drift: 'It says too much lately.', steady: null, lately: null, short: 'its chances are off lately' });
  expect(one({ drift: { state: 'steady', text: 'Holding up.' } })).toMatchObject({ drift: null, steady: 'Holding up.', lately: expect.stringContaining('Lately') });
  expect(one({ presence: { scores: { auc: 0.7 }, honest: { bss: 0.12 } } }).presence?.text).toMatch(/at least one deer on camera.*12% less error/);
  expect(one({})).toMatchObject({ drift: null, adapted: null, weekly: [], issuedWeekly: [], cameras: [], spots: [], factors: [], weather: null, presence: null });
  for (const junk of ['x', 4, [], [null, 3]]) expect(one({ factors: junk, weekly: junk, by_camera: junk, by_spot: junk, drift: junk, presence: junk, adapted: junk, weather_tested: junk })).toMatchObject({ weekly: [], cameras: [], factors: [], presence: null });
});

test('the newest things to log: only when the server lists them; the feeder is not about one camera', () => {
  expect(eventKinds({ event_kinds: ['off', 'awaiting', 'feeder', 'dance', 3] })).toEqual(['off', 'awaiting', 'feeder']);
  for (const bad of [null, 'x', {}, { event_kinds: 'off' }]) expect(eventKinds(bad)).toEqual([]);
  expect(visitKinds(true, true).map((k) => k.value)).not.toContain('awaiting');
  expect(visitKinds(true, true, EVENT_KINDS).map((k) => k.value)).toEqual(expect.arrayContaining(['awaiting', 'signal', 'feeder']));
  expect(visitKinds(true, true, EVENT_KINDS, false).map((k) => k.value)).toEqual(['card', 'refill', 'feeder', 'check', 'other']);
  const now = new Date();
  expect(visitProblem('p:1', now, now, 'feeder')).toBeNull();
  for (const k of ['awaiting', 'signal'] as const) expect(visitProblem('p:1', now, now, k)).toBe('Pick the one camera it’s about.');
  expect(visitProblem('c:a', null, now, 'signal')).toBe('Pick when it lost its signal.');
  expect(whenAsked('signal').ask).toBe('When did it lose its signal?');
  expect(savedWords('awaiting', 'Creek')).toBe('Saved: the card is still in Creek. The forecast updates shortly.');
  expect(logOf([{ refill_id: 1, ts: '2026-10-01T08:00:00', kind: 'feeder' }], () => undefined)[0].what).toBe('Feeder fixed or serviced');
});

test('a camera where it (almost) never came: plenty of hours, so it says less often, not "too few hours"', () => {
  const at = (seen: number) => placesOf([{ camera: 'q', name: 'Quiet', hours: 600, said: 0.12, seen, low: 0.01, high: 0.01, error: 0.1, usual_error: 0.1 }]);
  for (const seen of [0, 0.006]) {
    expect(at(seen)[0]).toMatchObject({ tone: 'less', low: seen, high: 0.01 });
    expect(placesLine(at(seen), 'camera')).toContain('Fewer visits than it said at Quiet.');
  }
});
