// "Wrong animal?" shown at once: only the fixed visit changes in the season log, the rest is the same, and the
// day's cards keep their keys (so the screen keeps the same cards and photos). Made-up data.
import { applyFixLocally, normalizeChoices, normalizeLook, othersText, queueFix, scopeText, whyNotSaved, type FixPick } from '../../src/lib/fixAnimal';
import { HttpError } from '../../src/lib/platform/http';
import { dayCards, dayUnits, normalizeSeason, type Season, type SeasonVisit } from '../../src/lib/serverPhotos';

const v = (start: string, end: string, cam: string, photo: number, most = 1): SeasonVisit => ({ start, end, most, cameras: [cam], photo, confidence: 0.7, checked: false });
const season = (): Season => ({
  groups: ['deer_all', 'buck', 'doe', 'turkey'],
  names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' },
  log: {
    deer_all: [v('2026-11-14T06:40:00', '2026-11-14T06:52:00', 'cam-a', 11, 2)],
    buck: [v('2026-11-14T06:40:00', '2026-11-14T06:50:00', 'cam-a', 11)],
    doe: [v('2026-11-14T06:45:00', '2026-11-14T06:52:00', 'cam-a', 12)],
    turkey: [v('2026-11-14T09:00:00', '2026-11-14T09:30:00', 'cam-b', 13, 4)],
  },
  cameras: { 'cam-a': 'Water hole', 'cam-b': 'Ridge' },
  cameraProperty: {},
  properties: [],
  first: '2026-11-14',
  last: '2026-11-14',
  covered: {},
  facts: {},
  people: [],
  drops: null,
  tz: 'UTC',
});
const pick = (label: string, group: FixPick['group'] = 'animal', count?: number): FixPick => ({ target: { photo_id: 1 }, label, group, name: label[0].toUpperCase() + label.slice(1), ...(count ? { count } : {}) });
const day = '2026-11-14';

test('a turkey that was a raccoon: that visit moves, checked by you, with the new count; nothing else changes', () => {
  const s = season();
  const t = applyFixLocally(s, { group: 'turkey', start: '2026-11-14T09:00:00', cameras: ['cam-b'] }, pick('raccoon', 'animal', 2));
  expect(t).not.toBe(s);
  expect(t.log.turkey).toEqual([]);
  expect(t.log.raccoon).toEqual([{ ...s.log.turkey[0], most: 2, checked: true, confidence: 1 }]);
  expect(t.groups).toContain('raccoon');
  expect(t.names.raccoon).toBe('Raccoon');
  expect(t.log.buck).toBe(t.log.buck); // (copies)
  expect(t.log.deer_all).toEqual(s.log.deer_all);
  expect(s.log.turkey).toHaveLength(1); // the old log is kept as it was, to go back to
});

test('the buck of a Buck + Doe visit was a doe: the visit stays one card, now Doe', () => {
  const s = season();
  expect(dayUnits(s, day).map((c) => c.name)).toEqual(['Buck + Doe', 'Turkey']);
  const t = applyFixLocally(s, { group: 'buck', start: '2026-11-14T06:40:00', cameras: ['cam-a'] }, pick('doe', 'deer'));
  expect(t.log.buck).toEqual([]);
  expect(t.log.doe.map((x) => x.start)).toEqual(['2026-11-14T06:40:00', '2026-11-14T06:45:00']);
  expect(t.log.deer_all).toEqual(s.log.deer_all);
  expect(dayUnits(t, day).map((c) => c.name)).toEqual(['Doe', 'Turkey']);
});

test('the whole deer visit was a raccoon, or nothing: its deer go with it', () => {
  const s = season();
  const at = { group: 'deer_all', start: '2026-11-14T06:40:00', cameras: ['cam-a'] };
  const r = applyFixLocally(s, at, pick('raccoon'));
  expect(r.log.deer_all).toEqual([]);
  expect(r.log.buck).toEqual([]);
  expect(r.log.doe).toEqual([]);
  expect(dayUnits(r, day).map((c) => c.name)).toEqual(['Raccoon', 'Turkey']);
  const none = applyFixLocally(s, at, pick('none', 'none'));
  expect(dayUnits(none, day).map((c) => c.name)).toEqual(['Turkey']);
  expect(none.log.none).toBeUndefined();
});

test('a lone buck that was a coyote: its deer visit goes too', () => {
  const s = season();
  s.log.doe = [];
  const t = applyFixLocally(s, { group: 'buck', start: '2026-11-14T06:40:00', cameras: ['cam-a'] }, pick('coyote'));
  expect(t.log.deer_all).toEqual([]);
  expect(dayUnits(t, day).map((c) => c.name)).toEqual(['Coyote', 'Turkey']);
});

test('a turkey that was a doe joins the deer', () => {
  const t = applyFixLocally(season(), { group: 'turkey', start: '2026-11-14T09:00:00', cameras: ['cam-b'] }, pick('doe', 'deer'));
  expect(t.log.deer_all.map((x) => x.start)).toEqual(['2026-11-14T06:40:00', '2026-11-14T09:00:00']);
  expect(dayUnits(t, day).map((c) => c.name)).toEqual(['Buck + Doe', 'Doe']);
});

test('a visit that is not there (already changed) leaves the log as it was', () => {
  const s = season();
  expect(applyFixLocally(s, { group: 'turkey', start: '2026-11-14T10:00:00', cameras: ['cam-b'] }, pick('raccoon'))).toBe(s);
});

test("the cards' keys are their visits: the same before and after a fix, and unique on the day", () => {
  const s = season();
  const before = dayUnits(s, day).map((c) => c.key);
  const t = applyFixLocally(s, { group: 'turkey', start: '2026-11-14T09:00:00', cameras: ['cam-b'] }, pick('raccoon'));
  expect(dayUnits(t, day).map((c) => c.key)).toEqual(before);
  const u = applyFixLocally(s, { group: 'buck', start: '2026-11-14T06:40:00', cameras: ['cam-a'] }, pick('doe', 'deer'));
  expect(dayUnits(u, day).map((c) => c.key)).toEqual(before);
  // a deer and a turkey at the same minute at the same camera: two keys
  s.log.turkey.push(v('2026-11-14T06:40:00', '2026-11-14T06:41:00', 'cam-a', 14));
  const keys = dayUnits(s, day).map((c) => c.key);
  expect(new Set(keys).size).toBe(keys.length);
  expect(dayCards(s, day, 'turkey').map((c) => c.key)).toEqual(['2026-11-14T06:40:00|cam-a', '2026-11-14T09:00:00|cam-b']);
});

test('fixes are saved one after another, in the order picked, even when one fails', async () => {
  const order: string[] = [];
  let open = 0;
  const json = (status: number, body: any) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body });
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const p = new URL(url).pathname;
    if (p === '/api/v1/health') return json(200, { ok: true, api_version: 1 });
    if (p === '/api/v1/whoami') return json(200, { role: 'admin' });
    open++;
    expect(open).toBe(1); // never two at once
    const body = init.body ? JSON.parse(init.body) : {};
    order.push(body.label);
    await new Promise((r) => setTimeout(r, 5));
    open--;
    const ok = body.label !== 'fawn';
    return json(ok ? 201 : 500, ok ? { correction_id: order.length, label: body.label } : { detail: 'no' });
  });
  const { manualPairing, pair } = await import('../../src/lib/forecastServer');
  await pair(manualPairing('https://forecast.example.com', 'test-token'));
  const a = queueFix(pick('doe', 'deer'));
  const b = queueFix(pick('fawn', 'deer'));
  const c = queueFix(pick('buck', 'deer'));
  await expect(a).resolves.toMatchObject({ label: 'doe' });
  await expect(b).rejects.toThrow();
  await expect(c).resolves.toMatchObject({ label: 'buck' });
  expect(order).toEqual(['doe', 'fawn', 'buck']);
});

test('junk in the picker or in what a fix would change is left out', () => {
  expect(normalizeChoices({ choices: [null, 7, { label: 'elk' }, { label: 'elk', name: 'Elk', group: 'odd', hint: 5, more: 'yes' }, { label: 'elk', name: 'Again' }] })).toEqual([{ label: 'elk', name: 'Elk', group: 'animal' }]);
  expect(normalizeChoices('x')).toEqual([]);
  for (const x of [null, [], 'x', {}, { photos: 1.5 }]) expect(normalizeLook(x)).toBeNull();
  const l = normalizeLook({ photos: 2, start: 5, end: '?', most: 900, labels: [null, { label: null, name: 'Not sure' }], now: 3, others: { a: 1 } })!;
  expect(l).toEqual({ photos: 2, start: null, end: null, most: 50, labels: [{ label: null, name: 'Not sure' }], now: null, others: [] });
  expect(scopeText(l)).toBe('This changes the whole visit: 2 photos.');
  expect(othersText(l)).toBe('');
});

test('why a fix was not saved: plain words for a busy server, with or without its own', () => {
  expect(whyNotSaved(new HttpError(503, 'Not saved, and nothing was changed: a sync is running'))).toBe('A sync is running.');
  for (const d of [undefined, '', ' . ']) expect(whyNotSaved(new HttpError(503, d))).toBe('The server is busy right now. Try again in a moment.');
});

test('a label that is also something every object has ("constructor", "__proto__") is a label like any other', () => {
  for (const label of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const raw = JSON.parse(`{"groups": ["turkey", ${JSON.stringify(label)}, "valueOf"], "names": {"turkey": "Turkey", ${JSON.stringify(label)}: "Odd one"},
      "log": {"turkey": [["2026-11-14T09:00:00", "2026-11-14T09:30:00", 1, "cam-b", 13, 0.7, "model"]],
              ${JSON.stringify(label)}: [["2026-11-14T10:00:00", "2026-11-14T10:00:00", 1, "constructor", 14, 0.7, "model"]]}}`);
    const s = normalizeSeason(raw);
    expect(s.groups).toEqual(['turkey', label]); // "valueOf" has no visits of its own
    expect(s.log[label]).toHaveLength(1);
    expect(s.names[label]).toBe('Odd one');
    expect(s.cameras['constructor']).toBeUndefined();
    const at = { group: 'turkey', start: '2026-11-14T09:00:00', cameras: ['cam-b'] };
    expect(applyFixLocally(s, at, pick(label)).log[label]).toHaveLength(2);
    // and into a log that doesn't have it yet
    const t = applyFixLocally(season(), { ...at }, pick(label));
    expect(t.log[label]).toHaveLength(1);
    expect(t.groups).toContain(label);
    expect(typeof t.names[label]).toBe('string');
    expect(dayUnits(t, day).length).toBeGreaterThan(0);
  }
});
