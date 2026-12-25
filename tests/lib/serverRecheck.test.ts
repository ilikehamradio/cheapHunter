// Reading the forecast server's "checking photos again" state: odd values are never shown. Made-up data.
import { normalizeRecheck, recheckLine, recheckSub, runLine } from '../../src/lib/serverRecheck';

const job = { id: 3, job: 'recheck:3', embed: true, done: 50, total: 200, photos_total: 80, changed: 0, paused: false, minutes_left: 90 };

test('a running check: the line and the time left', () => {
  const s = normalizeRecheck({ job, below: 0.6, model: { name: 'BioCLIP 2' }, runs: [] });
  expect(s.job).toMatchObject({ job: 'recheck:3', done: 50, total: 200, paused: false, minutesLeft: 90 });
  // the same units as the web app (A8): animals, in how many photos
  expect(recheckLine(s.job!)).toBe('Checking photos again: 25% (50 of 200 animals in 80 photos)');
  expect(recheckLine({ ...s.job!, photosTotal: 0 })).toBe('Checking photos again: 25% (50 of 200 animals)');
  expect(recheckSub(s.job!)).toBe('About 1.5 h left · New photos come first');
  expect(recheckSub({ ...s.job!, minutesLeft: 0, changed: 1 })).toBe('Almost done · 1 label changed so far · New photos come first');
  expect(s.model).toBe('BioCLIP 2');
  expect(s.below).toBe(0.6);
});

test('paused', () => {
  const s = normalizeRecheck({ job: { ...job, paused: true } });
  expect(recheckLine(s.job!)).toMatch(/^Paused: 25%/);
  expect(recheckSub(s.job!)).toContain('Resume to carry on');
});

test('odd values: no job, no notice, the default threshold, done never above total', () => {
  expect(normalizeRecheck({ job: { ...job, job: 'x' } }).job).toBeNull();
  expect(normalizeRecheck({ job: { ...job, done: 999 } }).job!.done).toBe(200);
  expect(normalizeRecheck({ job: { ...job, done: -4, minutes_left: 'soon' } }).job).toMatchObject({ done: 0, minutesLeft: null });
  expect(normalizeRecheck({ notice: { name: '' }, below: 5 })).toMatchObject({ notice: null, below: 0.6 });
  expect(normalizeRecheck(null)).toEqual({ job: null, notice: null, below: 0.6, model: null, lastRun: null });
});

test('the last run: only one that changed something and is not undone', () => {
  const run = { job: 'recheck:2', boxes: 3, photos: 1, undone: false };
  expect(runLine(normalizeRecheck({ runs: [run] }).lastRun!)).toBe('The last check changed 1 photo (3 animals)');
  expect(normalizeRecheck({ runs: [{ ...run, undone: true }] }).lastRun).toBeNull();
  expect(normalizeRecheck({ runs: [{ ...run, boxes: 0 }] }).lastRun).toBeNull();
  expect(normalizeRecheck({ runs: [{ ...run, job: 'undo:recheck:2' }] }).lastRun).toBeNull();
});
