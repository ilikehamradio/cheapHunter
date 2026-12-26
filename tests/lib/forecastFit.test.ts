/**
 * "Checked through": optional fields a newer server sends when a camera's newer photos aren't in yet (fit_through,
 * fit_hours_left_out, cameras_left_out, fit_note). Harmless when a server doesn't send them (v0.1.42) and when they
 * are junk. Made-up answers only.
 */
import { fitNote, fitThroughOf, normalizeForecast, notesWithoutFit } from '../../src/lib/forecastServer';

const NOW = new Date(2026, 11, 26, 9, 0, 0);
const NOTE = "Checked through Dec 12, when one camera's photos stop (likely a card not pulled yet). Newer photos from 1 camera count after the next card pull.";
const base = (over: Record<string, unknown> = {}) => normalizeForecast({ status: 'ok', animals: {}, hours: [], ...over });
const BAD_WORDS = /\bNaN\b|Invalid Date|\bundefined\b|\[object Object\]|\bInfinity\b|\bnull\b/;

test('a server that sends the fields: kept as sent', () => {
  const fc = base({ fit_through: '2026-12-12T17:00:00', fit_hours_left_out: 212, cameras_left_out: 1, fit_note: NOTE });
  expect(fc).toMatchObject({ fit_through: '2026-12-12T17:00:00', fit_hours_left_out: 212, cameras_left_out: 1, fit_note: NOTE });
  expect(fitNote(fc)).toBe(NOTE);
});

test('a server that sends none of them (v0.1.42): nothing is added, nothing is shown', () => {
  const fc = base();
  for (const k of ['fit_through', 'fit_hours_left_out', 'cameras_left_out', 'fit_note']) expect(k in fc, k).toBe(false);
  expect(fitNote(fc)).toBeNull();
  expect(fitThroughOf(fc.fit_through)).toBeNull();
  expect(notesWithoutFit(fc)).toEqual([]);
});

test('nothing waits: the server says null, and nothing is shown', () => {
  const fc = base({ fit_through: null, fit_hours_left_out: 0, cameras_left_out: 0, fit_note: null });
  expect(fc).toMatchObject({ fit_through: null, fit_hours_left_out: 0, cameras_left_out: 0, fit_note: null });
  expect(fitNote(fc)).toBeNull();
});

test.each([
  ['a number', 20261212], ['an empty string', ''], ['spaces', '   '], ['words', 'last week'], ['Feb 30', '2026-02-30T06:00:00'],
  ['month 13', '2026-13-01T06:00:00'], ['hour 25', '2026-12-12T25:00:00'], ['a list', ['2026-12-12T17:00:00']], ['an object', { at: 1 }],
  ['true', true], ['a date far ahead', '2031-01-01T00:00:00'], ['a date two days ahead', '2026-12-28T10:00:00'],
])('fit_through that is %s is as if not sent', (_what, v) => {
  expect(fitThroughOf(v, NOW)).toBeNull();
});

test.each([
  ['an hour two weeks back', '2026-12-12T17:00:00'], ['a day only', '2026-12-12'], ['today', '2026-12-26T08:00:00'],
  ['later today (the server clock is the camera\'s)', '2026-12-26T20:00:00'], ['with spaces around', ' 2026-12-12T17:00:00 '],
])('fit_through that is %s is kept', (_what, v) => {
  expect(fitThroughOf(v, NOW)).toBe(v.trim());
});

test('junk fit_through never reaches the forecast', () => {
  for (const v of [5, '', 'soon', '2026-02-30T06:00:00', [], {}, true, '2099-01-01T00:00:00']) expect('fit_through' in base({ fit_through: v }), JSON.stringify(v)).toBe(false);
});

test.each([
  ['text', '12'], ['negative', -3], ['NaN', NaN], ['Infinity', Infinity], ['a list', [1]], ['null', null], ['true', true],
])('a count that is %s is dropped', (_what, v) => {
  const fc = base({ fit_hours_left_out: v, cameras_left_out: v });
  expect('fit_hours_left_out' in fc).toBe(false);
  expect('cameras_left_out' in fc).toBe(false);
});
test('a count with a fraction is rounded; zero is kept', () => {
  expect(base({ fit_hours_left_out: 211.6, cameras_left_out: 0 })).toMatchObject({ fit_hours_left_out: 212, cameras_left_out: 0 });
});

test.each([
  ['an empty string', ''], ['spaces', '   \n '], ['a number', 5], ['a list', [NOTE]], ['an object', { text: NOTE }], ['true', true],
])('fit_note that is %s: no note', (_what, v) => {
  const fc = base({ fit_note: v });
  expect(fitNote(fc)).toBeNull();
  expect('fit_note' in fc).toBe(false);
});

test('fit_note with stray line breaks and spaces is one tidy line; a very long one is cut with an ellipsis', () => {
  expect(fitNote(base({ fit_note: `  Checked through Dec 12,\n\n  when one camera's   photos stop.  ` }))).toBe("Checked through Dec 12, when one camera's photos stop.");
  const long = fitNote(base({ fit_note: 'Checked through Dec 12. '.repeat(200) }))!;
  expect(long.length).toBeLessThanOrEqual(600);
  expect(long.endsWith('…')).toBe(true);
  expect(long).not.toMatch(BAD_WORDS);
});

test('fitNote on no forecast, or a forecast object that was never normalized', () => {
  expect(fitNote(null)).toBeNull();
  expect(fitNote(undefined)).toBeNull();
  expect(fitNote({ fit_note: 7 } as any)).toBeNull();
  expect(fitNote({ fit_note: '  ' })).toBeNull();
});

describe('the Notes list does not say the same sentence again', () => {
  const other = "Shooting hours shown are approximate: check your state's regulations.";
  test('the server repeats fit_note in notes[]: it is listed once, under the best sits', () => {
    const fc = base({ fit_note: NOTE, notes: [other, NOTE] });
    expect(notesWithoutFit(fc)).toEqual([other]);
  });
  test('the same sentence with different spacing still counts as the same', () => {
    expect(notesWithoutFit(base({ fit_note: NOTE, notes: [`  ${NOTE.replace(' when', '  when')} `, other] }))).toEqual([other]);
  });
  test('no fit_note: every note stays, the regulations note above all', () => {
    expect(notesWithoutFit(base({ notes: [other, NOTE] }))).toEqual([other, NOTE]);
  });
  test('a junk fit_note takes nothing out of the notes', () => {
    expect(notesWithoutFit(base({ fit_note: 5, notes: [other] }))).toEqual([other]);
  });
  test.each([[undefined], [null], ['x'], [5], [{}]])('notes that are not a list (%j): none', (notes) => {
    expect(notesWithoutFit({ fit_note: NOTE, notes } as any)).toEqual([]);
  });
  test('junk inside the notes list is left out, the real notes stay', () => {
    expect(notesWithoutFit({ notes: [other, null, 5, '', '  ', { a: 1 }] } as any)).toEqual([other]);
  });
});
