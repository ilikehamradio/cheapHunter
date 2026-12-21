// The wording over a forecast shown from the copy saved on the phone.
import { ageLabel, isOld, OLD_AFTER_MS, savedAtLabel, savedCopyNotice } from '../../src/lib/savedCopy';

const at = new Date(2026, 11, 22, 5, 42).getTime(); // a Tuesday, 5:42 AM local

test('saved-at label: time and weekday, with the date once it is over a week old', () => {
  const label = savedAtLabel(at, at + 3600e3);
  expect(label).toContain(new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  expect(label).toContain(new Date(at).toLocaleDateString([], { weekday: 'short' }));
  expect(savedAtLabel(at, at + 8 * 86400e3)).toContain(new Date(at).toLocaleDateString([], { month: 'short' }));
});

test('age label in plain words', () => {
  expect(ageLabel(at, at + 30e3)).toBe('just now');
  expect(ageLabel(at, at + 25 * 60e3)).toBe('25 minutes ago');
  expect(ageLabel(at, at + 60 * 60e3)).toBe('1 hour ago');
  expect(ageLabel(at, at + 3 * 3600e3)).toBe('3 hours ago');
  expect(ageLabel(at, at + 2 * 86400e3)).toBe('2 days ago');
  expect(ageLabel(at, at - 60e3)).toBe('just now'); // a clock that moved back
});

test('old after 12 hours', () => {
  expect(OLD_AFTER_MS).toBe(12 * 3600e3);
  expect(isOld(at, at + 11 * 3600e3)).toBe(false);
  expect(isOld(at, at + 13 * 3600e3)).toBe(true);
});

test('the banner: what it shows, why it will not update, and a warning when old', () => {
  const n = savedCopyNotice(at, 'server', { now: at + 2 * 3600e3 });
  expect(n.headline).toBe(`Offline: showing the forecast saved at ${savedAtLabel(at, at + 2 * 3600e3)} (2 hours ago).`);
  expect(n.detail).toMatch(/^It won't update until you have signal or your server is back\./);
  expect(n.old).toBeNull();
  expect(savedCopyNotice(at, 'server', { serverTrouble: true, now: at }).headline).toMatch(/^Your server had a problem: showing the forecast saved at/);
  const w = savedCopyNotice(at, 'weather', { now: at + 20 * 3600e3 });
  expect(w.detail).toMatch(/^It won't update until you have signal\./);
  expect(w.detail).not.toMatch(/server/);
  expect(w.old).toMatch(/more than 12 hours old/);
});
