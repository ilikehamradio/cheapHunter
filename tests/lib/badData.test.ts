// Bad, incomplete and missing data (bad-data sweep): every parser and normalizer the app feeds with typed, scanned,
// shared, restored or server-sent input gets junk. Never a crash with a programmer's message, and never "NaN",
// "Invalid Date" or "undefined" on a screen: either a plain message saying what to do, or the junk is left out.
// Made-up data only.
import { strToU8, zipSync } from 'fflate';
import { readBackup, restoreBackup } from '../../src/lib/backup';
import {
  bestWindows, dayOnly, dayRows, explainError, fmtWindow, normalizeForecast, normalizePairCode, normalizeProperties, normalizeSetupCode,
  PairingError, parseLocal, parsePairing, parseServerAddress, parseSetupLink, photosNoteOf, readManualInput, readPairingInput, upcomingWindows,
  waitingForCameraNote, windowPct,
} from '../../src/lib/forecastServer';
import { findSharedLocation } from '../../src/lib/sharedLocation';
import { cleanSettings, DEFAULT_SETTINGS, settings } from '../../src/lib/settings';
import { getDb, resetDbForTests } from '../../src/lib/db';
import { resetFakeFiles } from '../helpers/fakeFiles';
import { resetNodeDbs } from '../helpers/nodeSql';

const JUNK: unknown[] = [
  undefined, null, '', ' ', '\n\t', 'abc', 0, -1, 1e308, NaN, Infinity, true, false, [], {}, [null], { a: null },
  '{', '}', '{"kind":"cheaphunter-forecast"}', '{"v":1,"kind":"cheaphunter-forecast","url":"","token":""}', '\u0000', '🦌'.repeat(300),
  'x'.repeat(10000), '2026-02-30T06:00', 'javascript:alert(1)', 'file:///etc/passwd', 'https://', 'http//host', '../../x',
];
const BAD_WORDS = /\bNaN\b|Invalid Date|\bundefined\b|\[object Object\]|\bInfinity\b/;

/** Throws only a PairingError with a plain, non-empty sentence, or returns. */
function plainOrOk(f: () => unknown) {
  try {
    return { ok: true, v: f() };
  } catch (e) {
    expect(e).toBeInstanceOf(PairingError);
    expect((e as Error).message.trim().length).toBeGreaterThan(5);
    expect((e as Error).message).not.toMatch(BAD_WORDS);
    return { ok: false };
  }
}

// ---------------------------------------------------------------- pairing: typed, pasted and scanned
test.each(JUNK.map((j) => [j]))('server address, pairing text, codes and links: junk %#', (j) => {
  plainOrOk(() => parseServerAddress(j as string));
  plainOrOk(() => parsePairing(j as string));
  plainOrOk(() => readPairingInput(j as string));
  plainOrOk(() => readManualInput(j as string, j as string));
  plainOrOk(() => readManualInput('https://forecast.example.com', j as string));
  plainOrOk(() => readManualInput(j as string, 'test-token'));
  expect(() => normalizePairCode(j as string)).not.toThrow();
  expect(() => normalizeSetupCode(j as string)).not.toThrow();
  expect(() => parseSetupLink(j as string)).not.toThrow();
});

test.each([
  ['{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com"}', /key/i],
  ['{"v":1,"kind":"cheaphunter-forecast","token":"t"}', /address/i],
  ['{"v":2,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","token":"t"}', /newer/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","token":"t","role":"root"}', /key type/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","code":"ABCD"}', /pairing code/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":"ftp://forecast.example.com","token":"t"}', /https/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","token":"has space"}', /copy it again/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","token":null}', /key/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":5,"token":"t"}', /address/i],
  ['{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","tok', /copy the whole code/i],
  ['https://forecast.example.com', /CheapHunter Forecast pairing code/i],
])('a half or wrong pairing code names what is wrong: %s', (text, words) => {
  expect(() => parsePairing(text)).toThrow(words);
});

// ---------------------------------------------------------------- shared locations (Share to the app)
test.each(JUNK.map((j) => [j]))('a shared location that is junk is no location, never a crash: %#', (j) => {
  expect(findSharedLocation(j as string)).toBeNull();
});

test.each(['geo:200,0', 'geo:0,400', 'geo:abc,def', 'geo:', 'geo:NaN,NaN', 'https://maps.google.com/?q=999,999', 'https://maps.google.com/?q=,'])(
  'an out-of-range or empty shared location is no location: %s',
  (t) => {
    const r = findSharedLocation(t);
    if (r && r.kind === 'coord') {   // coord is [lon, lat]
      expect(Math.abs(r.coord[1])).toBeLessThanOrEqual(90);
      expect(Math.abs(r.coord[0])).toBeLessThanOrEqual(180);
    }
  },
);

// ---------------------------------------------------------------- what the server sends
test.each(JUNK.map((j) => [j]))('a forecast with junk in every field never shows NaN or Invalid Date: %#', (j) => {
  const fc = normalizeForecast({
    status: j, built_at: j, notes: j, hours: j, properties: j, selection: j,
    animals: { doe: { name: j, n_visits: j, windows: [{ start: j, end: j, p: j }, j], hours: [{ ts: j, p: j }, j] }, buck: j },
  });
  for (const w of bestWindows(fc, 'doe')) {
    const f = fmtWindow(w);
    expect(`${f.day} ${f.time}`).not.toMatch(BAD_WORDS);
    expect(windowPct(w) === null || Number.isFinite(windowPct(w))).toBe(true);
  }
  for (const row of dayRows(fc.animals.doe?.hours ?? [])) {
    expect(row.label).not.toMatch(BAD_WORDS);
    expect(Number.isFinite(row.best)).toBe(true);
  }
  expect(upcomingWindows(bestWindows(fc, 'doe'))).toBeInstanceOf(Array);
});

test.each(['', 'soon', '2026-02-30T06:00:00', '2026-13-01T06:00:00', '2026-04-31', '2026-12-20T25:00:00', '2026-12-20T06:61:00'])(
  'a time that is not a time is left out, never shown as Invalid Date: %s',
  (ts) => {
    expect(Number.isNaN(parseLocal(ts).getTime())).toBe(true);
    const fc = normalizeForecast({ animals: { doe: { windows: [{ start: ts, end: ts, p: 0.3 }], hours: [{ ts, p: 0.1 }] } } });
    expect(fc.animals.doe.windows).toEqual([]);
    expect(dayRows(fc.animals.doe.hours)).toEqual([]);
    expect(dayOnly(ts)).toBe('—');
  },
);

test('real times still read, including the hour the clocks skip and a leap day', () => {
  expect(parseLocal('2026-03-08T02:30:00').getTime()).not.toBeNaN();
  expect(parseLocal('2028-02-29T06:00:00').getDate()).toBe(29);
  expect(parseLocal('2026-12-20').getDate()).toBe(20);
});

test.each(JUNK.map((j) => [j]))('properties, notes and counts from a damaged answer: %#', (j) => {
  expect(() => normalizeProperties(j, 'admin')).not.toThrow();
  const props = normalizeProperties([{ property_id: 1, name: j, cameras: [{ camera: 'cam-a', name: j, lat: j, lon: j, facing: j, fov: j, range_m: j }, j] }, j], 'admin');
  const cam = props?.[0]?.cameras[0];
  if (cam) {
    expect(cam.lat === null || (typeof cam.lat === 'number' && Math.abs(cam.lat) <= 90)).toBe(true);
    expect((cam.lat === null) === (cam.lon === null)).toBe(true);
  }
  expect(() => photosNoteOf(j)).not.toThrow();
  const w = waitingForCameraNote({ waiting_for_camera: j });
  expect(w === null || !BAD_WORDS.test(w)).toBe(true);
});

test.each([undefined, null, '', new Error(''), new Error(), {}, { message: '' }, 'undefined'])(
  'an error with no words still says what to do: %#',
  (e) => {
    const m = explainError(e);
    expect(m.trim().length).toBeGreaterThan(10);
    expect(m).not.toMatch(BAD_WORDS);
  },
);

// ---------------------------------------------------------------- saved settings and backups
test.each([
  ['units', 5], ['units', 'furlongs'], ['appearance', null], ['basemap', 'moon'], ['parcelOpacity', 7], ['parcelOpacity', '0.5'],
  ['shootingOffsetMin', -30], ['shootingOffsetMin', 'thirty'], ['lastCenter', [999, 999]], ['lastCenter', 'here'], ['lastCenter', [1]],
  ['lastZoom', null], ['lastBearing', 'north'], ['showParcels', 'yes'], ['enabledSources', [1, 2]], ['coordFormat', ''],
  ['navOrientation', 1], ['acceptedDisclaimerVersion', -1], ['scentConeLengthM', 0], ['askBeforeRecording', 0],
])('a saved or restored setting that makes no sense keeps the default: %s = %j', (k, v) => {
  expect(cleanSettings({ [k]: v })).toEqual({});
});

test('good settings pass, unknown and junk ones are dropped', () => {
  const good = { units: 'metric', lastCenter: [-108.45, 33.3], parcelOpacity: 0.3, showParcels: false, enabledSources: { tn: false, x: 'no' } };
  expect(cleanSettings({ ...good, nope: 1, __proto__: { units: 'x' } })).toEqual({ ...good, enabledSources: { tn: false } });
  for (const j of JUNK) expect(() => cleanSettings(j)).not.toThrow();
  expect(cleanSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
});

const zipOf = (manifest: unknown) => zipSync({ 'cheap-hunter-backup.json': strToU8(typeof manifest === 'string' ? manifest : JSON.stringify(manifest)) });
const BASE = { format: 'cheap-hunter-backup', version: 1, created: 1 };

test.each([
  [new Uint8Array(0), /isn't a Cheap Hunter backup/],
  [strToU8('hello'), /isn't a Cheap Hunter backup/],
  [zipSync({ 'other.txt': strToU8('x') }), /isn't a Cheap Hunter backup/],
  [zipOf('{not json'), /damaged/],
  [zipOf({ ...BASE, format: 'other' }), /isn't a Cheap Hunter backup/],
  [zipOf({ ...BASE, tables: null }), /isn't a Cheap Hunter backup/],
  [zipOf({ ...BASE, version: 999, tables: {} }), /newer version/],
  [zipOf(null), /isn't a Cheap Hunter backup/],
])('a backup that is the wrong file, cut short or damaged says so: %#', (bytes, words) => {
  expect(() => readBackup(bytes)).toThrow(words);
});

describe('restoring a damaged or hand-edited backup', () => {
  beforeEach(() => {
    resetNodeDbs();
    resetDbForTests();
    resetFakeFiles();
  });

  test('tables that are not lists, rows that are not items and values that are not text or numbers are skipped', async () => {
    const manifest = {
      ...BASE,
      tables: {
        waypoints: [null, 5, 'x', [], { id: 'w1', name: 'Good stand', icon: 'stand', color: '#f00', lat: 33.3, lon: -108.45, created: 1, notes: { evil: 1 } },
          { id: 'w2', name: ['list'], icon: 'stand', color: '#0f0', lat: 33.31, lon: -108.46, created: true }],
        tracks: 'not a list',
        shapes: { s1: {} },
        track_points: [{ track_id: 'nope', t: 1, lat: 1, lon: 1 }],
        sneaky_table: [{ id: 1 }],
      },
      settings: { units: 'furlongs', parcelOpacity: 0.4, lastCenter: [999, 0] },
    };
    const before = { units: settings.units, center: [...settings.lastCenter] };
    const counts = await restoreBackup(zipOf(manifest));
    expect(counts.waypoints).toBe(1);            // w2's name is a list: it can't be a spot without a name
    expect(counts.tracks).toBe(0);
    const rows = await (await getDb()).all<{ id: string; name: string | null; notes: string | null }>('SELECT id, name, notes FROM waypoints ORDER BY id');
    expect(rows.map((r) => r.id)).toEqual(['w1']);
    expect(rows[0].notes).toBeNull();
    expect(settings.units).toBe(before.units);
    expect(settings.lastCenter).toEqual(before.center);
    expect(settings.parcelOpacity).toBe(0.4);
  });

  test('an item missing something it needs is skipped and the rest still restore', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: { waypoints: [
      { id: 'w1', name: 'Good stand', icon: 'stand', color: '#f00', lat: 33.3, lon: -108.45, created: 1 },
      { id: 'w2', icon: 'stand', color: '#f00', lat: 33.3, lon: -108.45, created: 1 },
      { name: 'No id', icon: 'stand', color: '#f00', lat: 33.3, lon: -108.45, created: 1 },
      { id: 'w4', name: 'No place', icon: 'stand', color: '#f00', created: 1 },
    ] } }));
    expect(counts.waypoints).toBe(1);
    expect((await (await getDb()).all<{ id: string }>('SELECT id FROM waypoints')).map((r) => r.id)).toEqual(['w1']);
  });
});
