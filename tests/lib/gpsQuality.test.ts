// GPS confidence rating (src/lib/gpsQuality.ts): accuracy radius and fix age in, a plain word out.
import { FAIR_M, formatAge, GOOD_M, gpsPillText, gpsQuality, STALE_MS } from '../../src/lib/gpsQuality';

const NOW = 1_800_000_000_000;
const at = (accuracy: number | null, ageMs = 1000, denied = false) => gpsQuality({ accuracy, timestamp: NOW - ageMs, denied }, NOW);

test('thresholds: up to 10 m good, up to 30 m fair, beyond that poor', () => {
  expect(GOOD_M).toBe(10);
  expect(FAIR_M).toBe(30);
  expect(at(3).level).toBe('good');
  expect(at(10).level).toBe('good');
  expect(at(10.4).level).toBe('good'); // rounds to 10
  expect(at(11).level).toBe('fair');
  expect(at(30).level).toBe('fair');
  expect(at(31).level).toBe('poor');
  expect(at(800).level).toBe('poor');
  expect(at(8)).toMatchObject({ label: 'Good', accuracyM: 8 });
});

test('a fix with no accuracy (or a junk one) is not trusted', () => {
  expect(at(null).level).toBe('poor');
  expect(at(Number.NaN).level).toBe('poor');
  expect(at(-1).level).toBe('poor');
});

test('stale: no new fix for 15 s is "No fix", however good the last one was', () => {
  expect(STALE_MS).toBe(15_000);
  expect(at(4, STALE_MS).level).toBe('good');
  const q = at(4, STALE_MS + 1);
  expect(q).toMatchObject({ level: 'none', label: 'No fix', accuracyM: null, ageMs: STALE_MS + 1 });
  expect(gpsQuality({ accuracy: 4, timestamp: NOW - 40_000 }, NOW, 60_000).level).toBe('good');
});

test('no fix yet, and location refused', () => {
  expect(gpsQuality({ accuracy: null, timestamp: null }, NOW)).toMatchObject({ level: 'none', ageMs: null });
  expect(gpsQuality({ accuracy: null, timestamp: null, denied: true }, NOW)).toMatchObject({ level: 'off', label: 'GPS off' });
  expect(gpsQuality({ accuracy: null, timestamp: null, denied: true }, NOW).tip).toMatch(/Tap My location/);
});

test('a fix stamped a little in the future (phone clock behind GPS time) counts as fresh', () => {
  expect(gpsQuality({ accuracy: 5, timestamp: NOW + 3000 }, NOW)).toMatchObject({ level: 'good', ageMs: 0 });
});

test('every level has a short plain tip', () => {
  for (const q of [at(5), at(20), at(60), at(5, 60_000), gpsQuality({ accuracy: null, timestamp: null, denied: true }, NOW)]) {
    expect(q.tip.length).toBeGreaterThan(10);
    expect(q.tip.length).toBeLessThan(120);
  }
  expect(at(20).tip).toMatch(/Stand still for a moment or step into an opening/);
});

test('formatAge', () => {
  expect(formatAge(2000)).toBe('2 s ago');
  expect(formatAge(90_000)).toBe('2 min ago');
  expect(formatAge(3 * 3600e3)).toBe('3 h ago');
});

test('the map pill says GPS and how close, in plain words (no "±", no bare "Good")', () => {
  const ft = (m: number) => `${Math.round(m * 3.28084)} ft`;
  expect(gpsPillText(at(5), ft)).toBe('GPS good · within 16 ft');
  expect(gpsPillText(at(20), ft)).toBe('GPS fair · within 66 ft');
  expect(gpsPillText(at(27.4), ft)).toBe('GPS fair · within 89 ft');
  expect(gpsPillText(at(40), ft)).toBe('GPS weak · within 131 ft, wait a moment');
  // a fix with no accuracy is weak, and the pill says nothing it doesn't know
  expect(gpsPillText(at(null), ft)).toBe('GPS weak · wait a moment');
  expect(gpsPillText(at(4, STALE_MS + 1), ft)).toBe('No GPS fix');
  expect(gpsPillText(gpsQuality({ accuracy: null, timestamp: null, denied: true }, NOW), ft)).toBe('GPS off');
  for (const q of [at(5), at(20), at(40), at(null)]) expect(gpsPillText(q, ft)).not.toMatch(/±|Good|Poor/);
});
