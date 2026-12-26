/**
 * Review round 2 (independent reviewer, made-up data only): cases the branch's own tests leave out.
 * Each test states what the screen should do; a failing one is a finding in ROUND2.md.
 */
import { fitNote, fitThroughOf, normalizeForecast, notesWithoutFit, sitRange } from '../../src/lib/forecastServer';

const base = (over: Record<string, unknown> = {}) => normalizeForecast({ status: 'ok', animals: {}, hours: [], ...over });

test('R2-N1: a long "checked through" note that is cut under the best sits is not also listed whole under Notes', () => {
  // three properties, one sentence each: longer than the 600 characters the screen keeps
  const one = (p: string) => `${p}: checked through Dec 12, when one camera's photos stop (likely a card not pulled yet). Newer photos from 1 camera count after the next card pull, and the forecast for this property leans on the older photos until then.`;
  const long = ['West Fork', 'Clear Creek', 'North ridge', 'Back forty'].map(one).join(' ');
  expect(long.length).toBeGreaterThan(600);
  const fc = base({ fit_note: long, notes: ['Forecast only.', long] });
  expect(fitNote(fc)).toMatch(/…$/);
  // the same sentence must not be said twice on one screen (the branch's own rule in notesWithoutFit)
  expect(notesWithoutFit(fc)).toEqual(['Forecast only.']);
});

test('R2-N2: a "checked through" day from long ago (a camera clock never set) is not shown as a real day', () => {
  const now = new Date(2026, 11, 26, 9);
  for (const v of ['1970-01-01T00:00:00', '0001-01-01', '2000-01-01T00:00:00']) expect(fitThroughOf(v, now), v).toBeNull();
});

test('R2-N3: a junk range is left out, not turned into "about 1–99%"', () => {
  const w = { start: '2026-12-27T07:00:00', end: '2026-12-27T09:00:00', p: null, ratio: 3, pct_low: -5, pct_high: 150 } as any;
  expect(sitRange(w) ?? '').not.toMatch(/1–99/);
});
