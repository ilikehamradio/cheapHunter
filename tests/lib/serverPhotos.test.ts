// The Season log's data and photos: who sees photos, what's kept of the server's answer, the wording, and how photos
// are fetched (the key in a header, never in an address; in memory only; no caching for share keys). Made-up data.
import { Preferences } from '@capacitor/preferences';
import { flushPromises } from '@vue/test-utils';

const native = vi.hoisted(() => ({ on: false, request: vi.fn() }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    Capacitor: { ...real.Capacitor, isNativePlatform: () => native.on },
    CapacitorHttp: { request: native.request },
  };
});

import { forecastServer, manualPairing, pair, resetLaunchStateForTests, webBase } from '../../src/lib/forecastServer';
import { getImage } from '../../src/lib/platform/http';
import {
  animalWord, chipsThatFit, withPicked,
  atOnce, badge, calRange, canSeePhotos, canSeeSeason, cardTime, dayCaption, dayCards, dayCounts, dayIso, dayTotals, dayUnits, fetchPhoto, getSeason, monthName, monthOf, monthWeeks, normalizeSeason, nounOf, nouns, PhotoUnavailable, PhotoUrls, sureNote,
  daysBetween, fmtSpan, lastDays, parseSeasonView, RANGES, rangeSpan, rangeWords, RECENT_DAYS, recentCards, seasonViewQuery, recentTotals, serverToday, spottedIn, spottedOn, startDay, visitDays, WEB_PHOTOS_NOTE,
} from '../../src/lib/serverPhotos';
import { kvKeys } from '../../src/lib/db';

const URL_ = 'https://forecast.example.com';
const RAW = {
  tz: 'America/Chicago',
  cameras: [{ camera: 'cam-a', name: 'Water hole', property_id: 1, note: 'secret note', lat: 1, lon: 2 }],
  groups: ['deer_all', 'buck', 'doe', 'turkey'],
  names: { any: 'Any animal', deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' },
  log: {
    deer_all: [
      ['2026-11-14T06:40:00', '2026-11-14T06:52:00', 1, 'cam-a', 11, 0.91, 'model', 40],
      ['2026-11-14T17:10:00', '2026-11-14T17:10:00', 3, 'cam-a', 12, 0.5, 'checked', 41],
      ['2026-11-15T07:00:00', '2026-11-15T07:05:00', 2, 'cam-a,cam-b', null, 0.8, 'model', null],
    ],
    buck: [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 1, 'cam-a', 11, 0.91, 'model', 40]],
    doe: [
      ['2026-11-14T17:10:00', '2026-11-14T17:10:00', 3, 'cam-a', 12, 0.5, 'checked', 41],
      ['2026-11-15T07:00:00', '2026-11-15T07:05:00', 2, 'cam-a,cam-b', null, 0.8, 'model', null],
    ],
    turkey: [['2026-11-14T09:00:00', '2026-11-14T09:30:00', 4, 'cam-a', 13, 0.35, 'zero-shot', 45]],
  },
  people: ['2026-11-14T12:00:00'],
  feeder: { times: ['07:00'] },
  days: { '2026-11-14': [24, 50, 30] },
};

const reply = (status: number, body: any, headers: Record<string, string> = {}) => ({
  ok: status < 400,
  status,
  headers: new Headers({ 'content-type': 'image/jpeg', ...headers }),
  json: async () => body,
  blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }),
});

let calls: { url: string; init: any }[] = [];
const WHO: Record<string, any> = {
  'test-token': { role: 'admin' },
  'chs_photos': { role: 'share', scopes: ['activity', 'forecast', 'photos'], properties: null, cameras: null },
  'chs_text': { role: 'share', scopes: ['activity', 'forecast'], properties: null, cameras: null },
  'chs_forecast': { role: 'share', scopes: ['forecast'], properties: null, cameras: null },
};

beforeEach(async () => {
  await Preferences.clear();
  native.on = false;
  native.request.mockReset();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  calls = [];
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    calls.push({ url, init });
    const u = new URL(url);
    if (u.pathname === '/api/v1/health') return reply(200, { ok: true, api_version: 1 });
    const who = WHO[(init.headers?.Authorization ?? '').replace('Bearer ', '')];
    if (!who) return reply(401, { detail: 'invalid or revoked token' });
    if (u.pathname === '/api/v1/whoami') return reply(200, who);
    if (u.pathname === '/web/api/season') return reply(200, RAW);
    if (u.pathname === '/web/api/photos/13/thumb') return reply(200, null, { 'X-CHF-Photo': 'unavailable' });
    if (u.pathname.startsWith('/web/api/photos/')) return who.role === 'admin' || who.scopes.includes('photos') ? reply(200, null) : reply(403, { detail: "this share key doesn't include 'photos'" });
    return reply(404, {});
  });
  let n = 0;
  (URL as any).createObjectURL = vi.fn(() => `blob:test/${++n}`);
  (URL as any).revokeObjectURL = vi.fn();
});

describe('who sees what', () => {
  test('admin, a share key with photos, one with activity only, one with the forecast only', () => {
    const p = (role: 'admin' | 'share', scopes?: string[]) => ({ url: URL_, token: 'x', role, scopes, pairedAt: 0 });
    expect([canSeePhotos(p('admin')), canSeeSeason(p('admin'))]).toEqual([true, true]);
    expect([canSeePhotos(p('share', ['activity', 'photos'])), canSeeSeason(p('share', ['activity', 'photos']))]).toEqual([true, true]);
    expect([canSeePhotos(p('share', ['activity'])), canSeeSeason(p('share', ['activity']))]).toEqual([false, true]);
    expect([canSeePhotos(p('share', ['forecast'])), canSeeSeason(p('share', ['forecast']))]).toEqual([false, false]);
    // photos without activity makes no sense (the server refuses it): no photos then
    expect(canSeePhotos(p('share', ['photos']))).toBe(false);
    expect(canSeePhotos(null)).toBe(false);
  });
});

describe('the season log', () => {
  test('keeps only what the screen shows: no notes or locations; people at a camera as times only, and none for a share key', () => {
    const s = normalizeSeason(RAW);
    expect(s.cameras).toEqual({ 'cam-a': 'Water hole' });
    expect(JSON.stringify(s)).not.toMatch(/secret note|"lat"|"lon"/);
    expect(s.people).toEqual(['2026-11-14T12:00:00']);
    expect(s.drops).toBeNull(); // no feeder in use
    const guest = { ...RAW, people: [], feeder: null }; // the server sends a share key no people
    expect([normalizeSeason(guest).people, normalizeSeason(guest).drops]).toEqual([[], null]);
    expect(s.log.turkey[0]).toEqual({ start: '2026-11-14T09:00:00', end: '2026-11-14T09:30:00', most: 4, cameras: ['cam-a'], photo: 13, confidence: 0.35, checked: false });
    expect(s.log.doe[0].checked).toBe(true);
    expect(s.log.doe[1].photo).toBeNull();
  });

  test('bad rows and bad shapes are dropped, not shown', () => {
    expect(() => normalizeSeason(null)).toThrow();
    const s = normalizeSeason({ groups: ['buck', 'ghost', 3], log: { buck: [['not a time'], 'x', ['2026-11-14T06:40:00', 7, 'x', 5, -1]] } });
    expect(s.groups).toEqual(['buck']);
    expect(s.log.buck).toHaveLength(1);
    expect(s.log.buck[0]).toMatchObject({ end: '2026-11-14T06:40:00', most: 1, cameras: [], photo: null });
  });

  test('days newest first, the animals spotted (no "All deer" sum), and the cards for All or one animal', () => {
    const s = normalizeSeason(RAW);
    expect(visitDays(s)).toEqual([{ day: '2026-11-15', visits: 1 }, { day: '2026-11-14', visits: 3 }]);
    expect(spottedOn(s, '2026-11-14')).toEqual([
      { group: 'buck', name: 'Buck', visits: 1 },
      { group: 'doe', name: 'Doe', visits: 1 },
      { group: 'turkey', name: 'Turkey', visits: 1 },
    ]);
    expect(dayCards(s, '2026-11-14', 'all').map((c) => c.group)).toEqual(['buck', 'turkey', 'doe']); // oldest first
    expect(dayCards(s, '2026-11-14', 'doe').map((c) => c.start)).toEqual(['2026-11-14T17:10:00']);
  });

  test("a day counts like the calendar and the web page (plain.js dayUnits): a buck and a doe together are one card, Buck + Doe", () => {
    const v = (st: string, en: string, cams: string, pid: number, most = 1) => [st, en, most, cams, pid, 0.8, 'model', 40];
    // the web test's day (tests/test_web.py test_day_units_count_like_the_calendar): 06:00 a buck and a doe together at
    // cam-a; 09:00 a doe alone; 20:00 a buck at cam-b while a doe at cam-c is a deer visit of its own; a turkey at noon
    const raw = {
      groups: ['deer_all', 'buck', 'doe', 'turkey'],
      names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' },
      cameras: [{ camera: 'cam-a', name: 'A' }, { camera: 'cam-b', name: 'B' }, { camera: 'cam-c', name: 'C' }],
      log: {
        deer_all: [
          v('2026-12-20T06:00:00', '2026-12-20T06:20:00', 'cam-a', 1, 2), v('2026-12-20T09:00:00', '2026-12-20T09:05:00', 'cam-a', 3),
          v('2026-12-20T20:00:00', '2026-12-20T20:10:00', 'cam-b', 4), v('2026-12-20T20:02:00', '2026-12-20T20:04:00', 'cam-c', 6),
          v('2026-12-21T06:00:00', '2026-12-21T06:01:00', 'cam-a', 7),
        ],
        buck: [v('2026-12-20T06:00:00', '2026-12-20T06:05:00', 'cam-a', 1), v('2026-12-20T20:00:00', '2026-12-20T20:10:00', 'cam-b', 4)],
        doe: [
          v('2026-12-20T06:10:00', '2026-12-20T06:20:00', 'cam-a', 2), v('2026-12-20T09:00:00', '2026-12-20T09:05:00', 'cam-a', 3),
          v('2026-12-20T20:02:00', '2026-12-20T20:04:00', 'cam-c', 6), v('2026-12-21T06:00:00', '2026-12-21T06:01:00', 'cam-a', 7),
        ],
        turkey: [v('2026-12-20T12:00:00', '2026-12-20T12:30:00', 'cam-a', 5)],
      },
    };
    const s = normalizeSeason(raw);
    const u = dayUnits(s, '2026-12-20');
    expect(u.map((c) => [c.photo, c.group, c.kinds])).toEqual([
      [1, 'deer_all', ['buck', 'doe']],
      [3, 'doe', ['doe']],
      [5, 'turkey', null],
      [4, 'buck', ['buck']],
      [6, 'doe', ['doe']],
    ]);
    // All 5 = the calendar's 4 deer visits + 1 turkey; the pills still say Buck 2, Doe 3
    expect(u.length).toBe(5);
    expect(u.filter((c) => c.kinds?.includes('buck')).length).toBe(2);
    expect(u.filter((c) => c.kinds?.includes('doe')).length).toBe(3);
    expect(spottedOn(s, '2026-12-20')).toEqual([
      { group: 'doe', name: 'Doe', visits: 3 },
      { group: 'buck', name: 'Buck', visits: 2 },
      { group: 'turkey', name: 'Turkey', visits: 1 },
    ]);
    expect(dayCards(s, '2026-12-20', 'all')).toEqual(u);
    expect(dayCards(s, '2026-12-20', 'doe').map((c) => c.photo)).toEqual([2, 3, 6]); // a pill: that kind's own visits
    expect(dayTotals(s, '2026-12-20')).toEqual({ all: 5, deer: 4, others: 1 });
    expect(dayCounts(s).visits).toEqual({ '2026-12-20': 5, '2026-12-21': 1 }); // the calendar square = All
    expect(dayUnits(s, '2026-12-22')).toEqual([]);
    // the "Buck + Doe" card: the "All deer" visit's best photo and times, its own badge word and "at once"
    const both = u[0];
    expect([both.name, both.start, both.end]).toEqual(['Buck + Doe', '2026-12-20T06:00:00', '2026-12-20T06:20:00']);
    expect(badge(both)).toBe('Probably deer');
    expect(cardTime(both)).toBe('6:00 AM–6:20 AM · 2 deer at once');
    expect(u[1].name).toBe('Doe');
    expect(new Set(u.map((c) => c.key)).size).toBe(5);
    // the heading in plain words, adding up to All
    const t = dayTotals(s, '2026-12-20');
    expect(dayCaption({ day: '2026-12-20', all: true, name: '', n: t.all, photos: true, deer: t.deer, others: t.others }).head).toBe('4 deer visits · 1 other animal visit');
    expect(dayCaption({ day: '2026-12-20', all: true, name: '', n: 1, photos: true, deer: 1, others: 0 }).head).toBe('1 deer visit');
    expect(dayCaption({ day: '2026-12-20', all: true, name: '', n: 2, photos: true, deer: 0, others: 2 }).head).toBe('No deer visits · 2 other animal visits');
    // without an "All deer" list (older data), each kind's visits on their own
    const old = normalizeSeason({ ...raw, groups: ['buck', 'doe', 'turkey'], log: { ...raw.log, deer_all: undefined } });
    expect(dayUnits(old, '2026-12-20').map((c) => [c.photo, c.group])).toEqual([[1, 'buck'], [2, 'doe'], [3, 'doe'], [5, 'turkey'], [4, 'buck'], [6, 'doe']]);
    // a server with no deer at all: the old heading
    const none = normalizeSeason({ groups: ['turkey'], names: { turkey: 'Turkey' }, log: { turkey: raw.log.turkey } });
    expect(dayTotals(none, '2026-12-20')).toEqual({ all: 1, deer: null, others: 1 });
    expect(dayCaption({ day: '2026-12-20', all: true, name: '', n: 1, photos: true, deer: null, others: 1 }).head).toBe('1 visit, all animals');
  });

  test("the web page's wording: Photos from, All, AI guess", () => {
    const s = normalizeSeason(RAW);
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: true })).toEqual({ title: 'Photos from Sat, Nov 14', head: '3 visits, all animals', note: '' });
    expect(dayCaption({ day: '2026-11-14', all: false, name: 'Buck', n: 1, photos: true }).head).toBe('Buck · 1 visit');
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: false })).toEqual({ title: 'Visits on Sat, Nov 14', head: '3 visits, all animals', note: 'Photos aren’t shared with this key.' });
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: false, needApp: true }).note).toBe(WEB_PHOTOS_NOTE);
    // why the day was picked to start, and "(today)"
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: true, auto: 'today', today: true })).toMatchObject({
      title: 'Photos from Sat, Nov 14 (today)',
      note: 'Today is picked to start. Tap any day on the calendar to see its photos.',
    });
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: true, auto: 'latest', month: 'November' }).note).toBe(
      'Picked to start: the latest day in November with photos. Tap any day on the calendar to see its photos.',
    );
    // an empty day says no photos were found: never that a camera was off
    const empty = dayCaption({ day: '2026-11-16', all: true, name: '', n: 0, photos: true, today: true });
    expect(empty).toEqual({
      title: 'Photos from Mon, Nov 16 (today)',
      head: 'No animal photos found for Mon, Nov 16',
      note: 'The cameras may have been running but caught no animals, or that day’s photos haven’t been added yet.',
    });
    expect(JSON.stringify(empty)).not.toMatch(/off|not running|switched/i);
    expect(dayCaption({ day: '2026-11-16', all: true, name: '', n: 0, photos: false }).head).toBe('No visits found for Mon, Nov 16');
    expect(dayCaption({ day: '2026-11-16', all: false, name: 'Buck', n: 0, photos: true, others: 2 }).head).toBe('No buck on this day');
    expect(WEB_PHOTOS_NOTE).toMatch(/Android app.*iPhone.*Safari/);
    const turkey = { ...s.log.turkey[0], name: 'Turkey' }, doe = { ...s.log.doe[0], name: 'Doe' };
    expect(badge(turkey)).toBe('Maybe turkey');
    expect(sureNote(turkey)).toBe('The computer’s guess: 35% sure');
    expect(badge(doe)).toBe('Checked by you');
    expect(sureNote(doe)).toBe('');
    expect(cardTime(turkey)).toBe('9:00 AM–9:30 AM · 4 turkeys at once');
    expect(cardTime(doe)).toBe('5:10 PM · 3 does at once');
  });

  test('keeps the days, first and last photo, camera hours, the weather and sun of each day, properties and the server zone', () => {
    const s = normalizeSeason({ ...RAW, first: '2026-11-14', last: '2026-11-15', properties: [{ property_id: 1, name: 'North lot', lat: 9 }], days: { '2026-11-14': [24, 50, 30, 5, 0.1, 40, '06:40', '17:10', 'Full'], bad: [1], '2026-11-15': 'x' } });
    expect(s.covered).toEqual({ '2026-11-14': 24 });
    expect([s.first, s.last, s.tz]).toEqual(['2026-11-14', '2026-11-15', 'America/Chicago']);
    expect(s.properties).toEqual([{ property_id: 1, name: 'North lot' }]);
    expect(s.cameraProperty).toEqual({ 'cam-a': 1 });
    expect(JSON.stringify(s)).not.toMatch(/"lat"/);
    expect(s.facts).toEqual({ '2026-11-14': { high: 50, low: 30, wind: 5, rain: 0.1, cloud: 40, sunrise: '06:40', sunset: '17:10', moon: 'full' } });
    expect(dayCounts(s)).toEqual({ visits: { '2026-11-14': 3, '2026-11-15': 1 }, photos: { '2026-11-14': 3 } });
    // no photos yet
    const none = normalizeSeason({ groups: [], log: {}, first: null, last: null });
    expect([none.first, none.last, none.covered]).toEqual([null, null, {}]);
  });

  test('the month calendar: month numbers, Monday-first weeks, the range, Dec→Jan, and the start day', () => {
    expect(monthOf('2026-12-24')).toBe(2026 * 12 + 11);
    expect(monthName(monthOf('2027-01-03'))).toBe('January 2027');
    expect(monthOf('2027-01-01') - monthOf('2026-12-31')).toBe(1);
    expect(dayIso(monthOf('2026-12-01'), 5)).toBe('2026-12-05');
    const dec = monthWeeks(monthOf('2026-12-01'));
    expect(dec[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']); // Dec 1, 2026 is a Tuesday
    expect(dec.flat().filter(Boolean)).toHaveLength(31);
    expect(dec.every((w) => w.length === 7)).toBe(true);
    expect(monthWeeks(monthOf('2027-02-01')).flat().filter(Boolean)).toHaveLength(28);
    // from the first photo's month to this month; a photo from a clock set ahead stretches it
    expect(calRange('2026-10-25', '2026-12-20', '2026-12-24')).toEqual({ min: monthOf('2026-10-25'), max: monthOf('2026-12-24') });
    expect(calRange('2026-10-25', '2027-02-01', '2026-12-24').max).toBe(monthOf('2027-02-01'));
    const m = monthOf('2026-12-01'),
      v = new Set(['2026-12-20', '2026-12-22', '2026-11-30']),
      c = new Set(['2026-12-23']);
    expect(startDay(m, '2026-12-22', v, c)).toEqual({ day: '2026-12-22', auto: 'today' });
    expect(startDay(m, '2026-12-24', v, c)).toEqual({ day: '2026-12-22', auto: 'latest' }); // today has none
    expect(startDay(m, '2026-12-21', v, c)).toEqual({ day: '2026-12-20', auto: 'latest' }); // never a day still to come
    expect(startDay(m, '2026-12-24', new Set(), c)).toEqual({ day: '2026-12-23', auto: '' });
    expect(startDay(m, '2026-12-24', new Set(), new Set())).toEqual({ day: null, auto: '' });
  });

  test("today on the server's clock, whatever the phone's zone", () => {
    const t = new Date('2027-01-01T03:30:00Z');
    expect(serverToday('America/Chicago', t)).toBe('2026-12-31');
    expect(serverToday('UTC', t)).toBe('2027-01-01');
    expect(serverToday('Not/AZone', t)).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(serverToday(null, t)).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  test('fetched with the key in the Authorization header from /web/api/season, and never saved on the phone', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const before = await kvKeys('');
    await getSeason({ cameras: ['cam-a'] });
    const c = calls.find((x) => x.url.includes('/web/api/season'))!;
    expect(c.url).toBe(`${URL_}/web/api/season?cameras=cam-a`);
    expect(c.init.headers.Authorization).toBe('Bearer chs_photos');
    expect(calls.every((x) => !x.url.includes('chs_photos'))).toBe(true);
    expect(await kvKeys('')).toEqual(before);
  });

  test('webBase refuses addresses apiBase refuses', () => {
    expect(webBase(URL_)).toBe(`${URL_}/web/api`);
    expect(() => webBase('javascript:alert(1)')).toThrow();
  });
});

describe('the Last 14 days view', () => {
  test('the days: today and the 13 before it, newest first, over a month and a year end', () => {
    expect(RECENT_DAYS).toBe(14);
    const d = lastDays('2027-01-05');
    expect(d).toHaveLength(14);
    expect(d[0]).toBe('2027-01-05');
    expect(d[5]).toBe('2026-12-31');
    expect(d[13]).toBe('2026-12-23');
    expect(lastDays('2026-03-01', 2)).toEqual(['2026-03-01', '2026-02-28']);
  });

  test('totals in visits, as the calendar counts them (never sightings); the cards newest first', () => {
    const s = normalizeSeason(RAW);
    const days = lastDays('2026-11-16');
    // Nov 14: buck, doe, turkey (3 visits); Nov 15: one doe visit at two cameras (1 visit, not 2)
    expect(spottedIn(s, days)).toEqual([
      { group: 'doe', name: 'Doe', visits: 2 },
      { group: 'buck', name: 'Buck', visits: 1 },
      { group: 'turkey', name: 'Turkey', visits: 1 },
    ]);
    const t = recentTotals(s, days);
    expect(t).toEqual({ all: 4, deer: 3, others: 1 });
    // All adds up the calendar's squares for those days
    const c = dayCounts(s).visits;
    expect(t.all).toBe(days.reduce((n, d) => n + (c[d] ?? 0), 0));
    const all = recentCards(s, days, 'all');
    expect(all.map((x) => x.start)).toEqual(['2026-11-15T07:00:00', '2026-11-14T17:10:00', '2026-11-14T09:00:00', '2026-11-14T06:40:00']);
    expect(recentCards(s, days, 'doe').map((x) => x.start)).toEqual(['2026-11-15T07:00:00', '2026-11-14T17:10:00']);
    // only those days
    expect(recentCards(s, lastDays('2026-11-30'), 'all')).toEqual([]);
    expect(recentTotals(s, lastDays('2026-11-30'))).toEqual({ all: 0, deer: 0, others: 0 });
  });
});

describe('the Season log ranges', () => {
  test('the ranges, in order; their words', () => {
    expect(RANGES.map((r) => r.label)).toEqual(['Last 7 days', 'Last 14 days', 'Last 30 days', 'Whole season', 'Custom']);
    expect(rangeWords('7')).toBe('the last 7 days');
    expect(rangeWords('season')).toBe('the whole season');
    expect(rangeWords('custom')).toBe('these days');
  });

  test('days between two days, newest first; none when backwards or not days', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30']);
    expect(daysBetween('2026-11-16', '2026-11-16')).toEqual(['2026-11-16']);
    expect(daysBetween('2026-11-17', '2026-11-16')).toEqual([]);
    expect(daysBetween('x', '2026-11-16')).toEqual([]);
    // a spring-forward day in the server's zone is still one day (the days are dates, not times)
    expect(daysBetween('2026-03-07', '2026-03-09')).toHaveLength(3);
  });

  test('each range\'s span: N days to today; the season from its first day; Custom kept inside it and in order', () => {
    const t = '2026-11-16';
    expect(rangeSpan('7', t, '2026-09-01', t)).toEqual({ from: '2026-11-10', to: t });
    expect(rangeSpan('14', t, null, null)).toEqual({ from: '2026-11-03', to: t });
    expect(rangeSpan('30', t, '2026-09-01', t)).toEqual({ from: '2026-10-18', to: t });
    expect(rangeSpan('season', t, '2025-09-01', t)).toEqual({ from: '2025-09-01', to: t });
    expect(rangeSpan('season', t, null, null)).toEqual({ from: t, to: t });
    // the server's season start: used inside the log; an older server, a later or a too-early one changes nothing
    expect(rangeSpan('season', t, '2025-09-01', t, undefined, '2026-07-01')).toEqual({ from: '2026-07-01', to: t });
    expect(rangeSpan('season', t, '2026-09-01', t, undefined, '2026-07-01')).toEqual({ from: '2026-09-01', to: t });
    expect(rangeSpan('season', t, '2025-09-01', t, undefined, '2027-07-01')).toEqual({ from: '2025-09-01', to: t });
    expect(rangeSpan('season', t, '2025-09-01', t, undefined, null)).toEqual({ from: '2025-09-01', to: t });
    expect(rangeSpan('custom', t, '2025-09-01', t, { from: '2025-10-01', to: '2025-10-05' }, '2026-07-01')).toEqual({ from: '2025-10-01', to: '2025-10-05' });
    expect(normalizeSeason({ season_start: '2026-07-01' }).seasonStart).toBe('2026-07-01');
    expect(normalizeSeason({ season_start: 'soon' }).seasonStart).toBe(null);
    // a photo stamped after today (a camera's clock ahead): the season runs to it
    expect(rangeSpan('season', t, '2026-09-01', '2026-11-18').to).toBe('2026-11-18');
    expect(rangeSpan('custom', t, '2026-09-01', t, { from: '2026-10-05', to: '2026-10-01' })).toEqual({ from: '2026-10-01', to: '2026-10-05' });
    expect(rangeSpan('custom', t, '2026-09-01', t, { from: '2026-01-01', to: '2027-05-01' })).toEqual({ from: '2026-09-01', to: t });
    expect(rangeSpan('custom', t, '2026-09-01', t, { from: 'nope' })).toEqual({ from: '2026-11-03', to: t });
  });

  test('the span in words: years only when it isn\'t all this year; one day once', () => {
    expect(fmtSpan('2026-11-03', '2026-11-16', '2026-11-16')).toBe('Nov 3 – Nov 16');
    expect(fmtSpan('2026-11-16', '2026-11-16', '2026-11-16')).toBe('Nov 16');
    expect(fmtSpan('2025-12-20', '2026-01-02', '2026-01-02')).toBe('Dec 20, 2025 – Jan 2, 2026');
    expect(fmtSpan('2025-10-01', '2025-10-31', '2026-01-02')).toBe('Oct 1, 2025 – Oct 31, 2025');
  });

  test('links: always Last 14 days unless one names a range or the calendar; the old ?view=recent is 14 days', () => {
    expect(parseSeasonView({})).toEqual({ view: 'range', range: '14' });
    expect(parseSeasonView({ view: 'recent' })).toEqual({ view: 'range', range: '14' });
    expect(parseSeasonView({ view: 'calendar' })).toEqual({ view: 'calendar', range: '14' });
    expect(parseSeasonView({ range: '30' })).toEqual({ view: 'range', range: '30' });
    expect(parseSeasonView({ range: '9000' })).toEqual({ view: 'range', range: '14' });
    expect(parseSeasonView({ range: 'custom', from: '2026-10-01', to: 'bad' })).toEqual({ view: 'range', range: 'custom', from: '2026-10-01' });
    expect(seasonViewQuery('range', '7')).toEqual({ range: '7' });
    expect(seasonViewQuery('calendar', '7')).toEqual({ view: 'calendar' });
    expect(seasonViewQuery('range', 'custom', { from: '2026-10-01', to: '2026-10-05' })).toEqual({ range: 'custom', from: '2026-10-01', to: '2026-10-05' });
  });

  test('a deer visit past midnight still finds the kind of deer that came in it after midnight', () => {
    const s = normalizeSeason({
      groups: ['deer_all', 'buck'],
      names: { deer_all: 'All deer', buck: 'Buck' },
      log: { deer_all: [['2026-11-14T23:50:00', '2026-11-15T00:20:00', 1, 'a', 5, 0.9, 'model']], buck: [['2026-11-15T00:05:00', '2026-11-15T00:10:00', 1, 'a', 6, 0.9, 'model']] },
    });
    const u = dayUnits(s, '2026-11-14');
    expect(u.map((c) => [c.group, c.name])).toEqual([['buck', 'Buck']]);
  });

  test('a whole season of busy cameras stays quick: totals and cards for 365 days in well under a second', () => {
    const log: Record<string, unknown[]> = { deer_all: [], doe: [], turkey: [] };
    for (let d = 0; d < 365; d++)
      for (let i = 0; i < 15; i++) {
        const day = lastDays('2026-11-16', 365)[d],
          ts = `${day}T${String(5 + i).padStart(2, '0')}:00:00`;
        log.deer_all.push([ts, ts, 1, 'a', d * 100 + i + 1, 0.9, 'model']);
        log.doe.push([ts, ts, 1, 'a', d * 100 + i + 1, 0.9, 'model']);
        log.turkey.push([`${day}T${String(5 + i).padStart(2, '0')}:30:00`, `${day}T${String(5 + i).padStart(2, '0')}:30:00`, 1, 'b', null, 0.5, 'model']);
      }
    for (const g of Object.keys(log)) (log[g] as string[][]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const s = normalizeSeason({ groups: ['deer_all', 'doe', 'turkey'], names: { deer_all: 'All deer', doe: 'Doe', turkey: 'Turkey' }, log });
    const days = daysBetween(rangeSpan('season', '2026-11-16', lastDays('2026-11-16', 365)[364], '2026-11-16').from, '2026-11-16');
    const t0 = performance.now();
    const t = recentTotals(s, days);
    const cards = recentCards(s, days, 'all');
    spottedIn(s, days);
    dayCounts(s);
    const ms = performance.now() - t0;
    expect(t.all).toBe(365 * 30);
    expect(cards).toHaveLength(365 * 30);
    expect(cards[0].start > cards[cards.length - 1].start).toBe(true);
    expect(ms).toBeLessThan(1000);
  });
});

describe('photos', () => {
  test('admin: the key goes in a header, never the address; an object URL comes back', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const u = await fetchPhoto(11, 'thumb');
    expect(u).toMatch(/^blob:/);
    const c = calls.find((x) => x.url.includes('/photos/11'))!;
    expect(c.url).toBe(`${URL_}/web/api/photos/11/thumb`);
    expect(c.url).not.toMatch(/token|key=|test-token/);
    expect(c.init.headers.Authorization).toBe('Bearer test-token');
    expect(c.init.credentials).toBe('omit');
  });

  test('share key with photos: asked with no caching (no-store), the full photo from /photos/{id}', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    await fetchPhoto(12, 'full');
    const c = calls.find((x) => x.url.endsWith('/web/api/photos/12'))!;
    expect(c.init.cache).toBe('no-store');
    expect(c.init.headers['Cache-Control']).toBe('no-store');
    expect(c.url).not.toContain('chs_photos');
  });

  test('admin requests may use the normal cache', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    await fetchPhoto(12, 'full');
    expect(calls.find((x) => x.url.endsWith('/photos/12'))!.init.cache).toBeUndefined();
  });

  test("a share key without photos is refused by the server (403), and it's an error, not a picture", async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    await expect(fetchPhoto(12, 'thumb')).rejects.toMatchObject({ status: 403 });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  test("the server's own \"not available\" picture is PhotoUnavailable", async () => {
    await pair(manualPairing(URL_, 'test-token'));
    await expect(fetchPhoto(13, 'thumb')).rejects.toBeInstanceOf(PhotoUnavailable);
    await expect(fetchPhoto(0, 'thumb')).rejects.toBeInstanceOf(PhotoUnavailable);
  });

  test('photos are never written to the phone: no new database keys after fetching some', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const before = await kvKeys('');
    await fetchPhoto(11, 'thumb');
    await fetchPhoto(12, 'full');
    expect(await kvKeys('')).toEqual(before);
  });

  test('offline: a connection failure is thrown as is (the screen says photos need a connection)', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    (globalThis.fetch as any).mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(fetchPhoto(11, 'thumb')).rejects.toThrow('Failed to fetch');
  });
});

describe('phone (native HTTP)', () => {
  beforeEach(() => (native.on = true));

  test('the image comes back as base64 from CapacitorHttp, headers in the request, nothing in the address', async () => {
    native.request.mockResolvedValue({ status: 200, data: btoa('\xff\xd8\xff'), headers: { 'Content-Type': 'image/jpeg' } });
    const r = await getImage('https://forecast.example.com/web/api/photos/5', { headers: { Authorization: 'Bearer chs_x' }, noStore: true });
    expect(r.blob.size).toBe(3);
    expect(r.blob.type).toBe('image/jpeg');
    const req = native.request.mock.calls[0][0];
    expect(req).toMatchObject({ method: 'GET', url: 'https://forecast.example.com/web/api/photos/5', responseType: 'blob' });
    expect(req.headers).toMatchObject({ Authorization: 'Bearer chs_x', 'Cache-Control': 'no-store' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('errors and the "not available" header come through', async () => {
    native.request.mockResolvedValue({ status: 403, data: { detail: 'no' }, headers: {} });
    await expect(getImage('https://forecast.example.com/web/api/photos/5', {})).rejects.toMatchObject({ status: 403, detail: 'no' });
    native.request.mockResolvedValue({ status: 200, data: btoa('x'), headers: { 'X-CHF-Photo': 'unavailable' } });
    expect((await getImage('https://forecast.example.com/web/api/photos/5', {})).headers['x-chf-photo']).toBe('unavailable');
  });

  test('a key is never sent over plain http without an agreement', async () => {
    await expect(getImage('http://forecast.example.com/web/api/photos/5', { headers: { Authorization: 'Bearer x' } })).rejects.toThrow(/unencrypted/);
    expect(native.request).not.toHaveBeenCalled();
  });
});

describe('PhotoUrls', () => {
  test('runs a few at a time, and clear() revokes every URL it made', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    let open = 0,
      most = 0;
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      open++;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return real(url, init);
    });
    const urls = new PhotoUrls(2);
    const got = await Promise.all([11, 12, 14, 15, 16].map((id) => urls.get(id, 'thumb')));
    expect(most).toBeLessThanOrEqual(2);
    expect(urls.size).toBe(5);
    urls.drop(got[0]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(got[0]);
    urls.clear();
    expect(urls.size).toBe(0);
    for (const u of got) expect(URL.revokeObjectURL).toHaveBeenCalledWith(u);
  });

  test('keepThumbs: each thumbnail fetched once and kept (drop keeps it), the oldest out past the limit, clear() revokes all', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const n = () => (globalThis.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes('/photos/')).length;
    const urls = new PhotoUrls(2, 2);
    const before = n();
    const [a, a2] = await Promise.all([urls.get(11, 'thumb'), urls.get(11, 'thumb')]);
    expect(a2).toBe(a);
    expect(n()).toBe(before + 1);
    urls.drop(a);
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(a);
    const b = await urls.get(12, 'thumb');
    expect(await urls.get(11, 'thumb')).toBe(a); // used again: now 12 is the one used longest ago
    expect(n()).toBe(before + 2);
    await urls.get(14, 'thumb'); // a third: the one used longest ago (12) goes
    await flushPromises();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(b);
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(a);
    urls.clear();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(a);
    expect(urls.size).toBe(0);
  });

  test('a fetch still waiting when cleared is canceled and leaves no URL behind', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const urls = new PhotoUrls(1);
    const a = urls.get(11, 'thumb');
    const b = urls.get(12, 'thumb');
    urls.clear();
    await expect(b).rejects.toThrow('Canceled');
    await a.catch(() => {});
    expect(urls.size).toBe(0);
  });
});

describe('photo badges and captions, word for word as the web page (F23)', () => {
  const v = (confidence: number, checked = false, name = 'Buck') => ({ start: '2026-11-14T07:10:00', end: '2026-11-14T07:10:00', most: 1, cameras: ['c'], photo: 1, confidence, checked, name });
  test('Very likely / Probably / Maybe at 90% and 60%, for every animal; Checked by you; the percent only in the note', () => {
    expect(badge(v(0.9))).toBe('Very likely buck');
    expect(badge(v(0.899))).toBe('Probably buck');
    expect(badge(v(0.6))).toBe('Probably buck');
    expect(badge(v(0.599))).toBe('Maybe buck');
    expect(badge(v(0.95, false, 'Raccoon'))).toBe('Very likely raccoon');
    expect(badge(v(0.7, false, 'Any deer'))).toBe('Probably deer');
    expect(badge(v(0.3, false, 'Coyote (or dog)'))).toBe('Maybe coyote');
    expect(badge(v(0.2, true, 'Raccoon'))).toBe('Checked by you');
    for (const c of [0.95, 0.7, 0.3]) expect(badge(v(c))).not.toMatch(/%|AI|guess/);
    expect(sureNote(v(0.874))).toBe('The computer’s guess: 87% sure');
  });
  test('"· 7 raccoons at once", with the web page’s plurals', () => {
    expect(nounOf('Any deer')).toBe('deer');
    expect(['deer', 'elk', 'raccoon', 'turkey', 'fox', 'opossum', 'squirrel', 'buck', 'doe', 'black bear', 'bobcat', 'bird', 'wild hog', 'person', 'family'].map(nouns)).toEqual(
      ['deer', 'elk', 'raccoons', 'turkeys', 'foxes', 'opossums', 'squirrels', 'bucks', 'does', 'black bears', 'bobcats', 'birds', 'wild hogs', 'persons', 'families'],
    );
    expect(atOnce(7, 'Raccoon')).toBe(' · 7 raccoons at once');
    expect(atOnce(1, 'Raccoon')).toBe('');
    expect(cardTime({ ...v(0.9, false, 'Raccoon'), most: 7 })).toBe('7:10 AM · 7 raccoons at once');
    expect(cardTime(v(0.9))).toBe('7:10 AM');
  });
});

describe('one animal of the season log', () => {
  const v = (d: string, id: number | null = 1) => [`${d}T06:00:00`, `${d}T06:05:00`, 1, 'cam-a', id, 0.9, 'model', 40];
  const s = normalizeSeason({
    tz: 'UTC', first: '2026-12-01', last: '2026-12-03', groups: ['deer_all', 'doe', 'buck', 'deer'],
    names: { deer_all: 'All deer', doe: 'Doe', buck: 'Buck', deer: 'Deer (sex unknown)' },
    cameras: [], properties: [], days: {},
    log: { deer_all: [v('2026-12-01'), v('2026-12-02')], doe: [v('2026-12-01'), v('2026-12-02', null), ['junk'], null], buck: [v('2026-12-01')], deer: 'junk' },
  });
  test('its own visits by day; a buck and a doe together are one under All', () => {
    expect(dayCounts(s).visits).toEqual({ '2026-12-01': 1, '2026-12-02': 1 });
    expect(dayCounts(s, 'doe')).toEqual({ visits: { '2026-12-01': 1, '2026-12-02': 1 }, photos: { '2026-12-01': 1 } });
    expect(dayCounts(s, 'buck').visits).toEqual({ '2026-12-01': 1 });
    for (const g of ['deer', 'gone', '__proto__', '']) expect(dayCounts(s, g).visits).toEqual({});
  });
  test('names in a sentence, and the picked one with 0', () => {
    expect(['Doe', 'Deer (sex unknown)', 'Fawn (spotted)', 'Bird (other)', ''].map(animalWord)).toEqual(['doe', 'unknown-sex deer', 'fawn', 'bird', '']);
    expect(withPicked([], 'doe', 'Doe')).toEqual([{ group: 'doe', name: 'Doe', visits: 0 }]);
    expect(withPicked([], 'all', '')).toEqual([]);
  });
  test('chips that fit in two rows', () => {
    expect(chipsThatFit([0, 0, 0], 0, 8, 2, 0, 0)).toEqual([0, 1, 2]);
    expect(chipsThatFit([90, 90, 90, 90, 90, 90], 288, 8, 2, 90, 0)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(chipsThatFit(Array(9).fill(90), 288, 8, 2, 90, 0)).toEqual([0, 1, 2, 3, 4]);
    expect(chipsThatFit(Array(9).fill(90), 288, 8, 2, 90, 8)).toEqual([0, 1, 2, 3, 8]);
    expect(chipsThatFit([90, 500, 500], 288, 8, 2, 90, 2)).toEqual([0, 2]);
    expect(chipsThatFit([], 288, 8, 2, 90, 0)).toEqual([]);
  });
});

test('Deer (All) includes buck, doe, fawn and unknown sex, leaving other animals out', () => {
  const groups = ['buck', 'doe', 'fawn', 'deer', 'turkey'];
  const day = '2026-11-14';
  const rows = groups.map((_, i) => {
    const time = `${day}T1${i}:00:00`;
    return [time, time, 1, 'a', i + 1, 0.9, 'model'];
  });
  const log = Object.fromEntries(groups.map((g, i) => [g, [rows[i]]]));
  for (const s of [normalizeSeason({ groups, log }),
    normalizeSeason({ groups: ['deer_all', ...groups], log: { ...log, deer_all: rows.slice(0, 4) } })]) {
    expect(dayCounts(s, 'deer_all').visits[day]).toBe(4);
    expect(recentCards(s, [day], 'deer_all').map(c => c.group)).toEqual(['deer', 'fawn', 'doe', 'buck']);
    expect(dayCounts(s).visits[day]).toBe(5);
  }
});
