// The server shell's owner settings (src/server/admin.ts): Animals and Advanced. Junk, gaps and out-of-range values
// from the server end as a plain "not known" or are dropped, never a crash, NaN or a wrong number. All data made up.
import {
  ADMIN_ROUTES,
  ADVANCED_FIELDS,
  animalsOff,
  choicesFor,
  createAdminClient,
  normalizeAdvanced,
  normalizeAnimals,
  recountLine,
  relabelLine,
  type AdvancedField,
} from '../../src/server/admin';
import { SERVER_SECTIONS } from '../../src/server/nav';
import { routes } from '../../src/server/router';

const JUNK = [undefined, null, '', 'abc', 0, -1, NaN, Infinity, [], [1, 2], {}, { species: 'x', always_on: 7 }, { values: 'x', recount: [] }, true];

describe('Animals', () => {
  test.each(JUNK)('junk %j: an empty list, no crash', (raw) => {
    const a = normalizeAnimals(raw);
    expect(a.species).toEqual([]);
    expect(a.alwaysOn).toEqual([]);
    expect(a.relabeling).toBe(false);
    expect(a.last).toBeNull();
    expect(relabelLine(a)).toBe('');
  });

  test('rows with a bad, missing or repeated key are dropped; a missing name is made from the key; on unless told off', () => {
    const a = normalizeAnimals({
      species: [
        { key: 'turkey', name: 'Turkey', hint: 'Wild turkey', on: true },
        { key: 'bear', name: 'Bear', hint: 'Only if bears live in your area', on: false },
        { key: 'wild_hog', on: 'no' },
        { key: 'turkey', name: 'Again' },
        { key: 'Bad Key!' },
        { key: '' },
        { name: 'No key' },
        { key: 7 },
        null,
        'elk',
        { key: 'x'.repeat(40) },
      ],
      always_on: [{ key: 'deer', name: 'Deer: bucks, does and fawns' }, { key: 'deer', name: 'Twice' }, { key: 'none' }, null, 4],
      classified: false,
      reclassify_pending: 'yes',
      last_reclassify: { changed: -4, photos_recounted: 'many' },
    });
    expect(a.species.map((s) => s.key)).toEqual(['turkey', 'bear', 'wild_hog']);
    expect(a.species[2]).toMatchObject({ name: 'Wild hog', hint: '', on: true });
    expect(a.alwaysOn).toEqual([{ key: 'deer', name: 'Deer: bucks, does and fawns' }]);
    expect(a.classified).toBe(false);
    expect(a.relabeling).toBe(false);
    expect(a.last).toEqual({ changed: 0, photos: 0 });
    expect(animalsOff(a.species)).toEqual(['bear']);
  });

  test('the relabel line: under way, the last result with plain counts, or nothing', () => {
    expect(relabelLine({ relabeling: true, last: null, classified: true })).toMatch(/^Relabeling your photos/);
    expect(relabelLine({ relabeling: false, last: { changed: 1, photos: 1 }, classified: true })).toBe('Last relabel: 1 label changed, 1 photo recounted.');
    expect(relabelLine({ relabeling: false, last: { changed: 1234, photos: 5678 }, classified: true })).toBe('Last relabel: 1,234 labels changed, 5,678 photos recounted.');
    expect(relabelLine({ relabeling: false, last: null, classified: true })).toBe('');
  });

  test('saving sends only real class names, sorted by the caller, with the shell header and no key', async () => {
    const calls: any[] = [];
    const http = { getJson: vi.fn(), postJson: vi.fn(), deleteJson: vi.fn(), putJson: vi.fn(async (url: string, body: unknown, o: any) => void calls.push({ url, body, o })) };
    await createAdminClient('https://forecast.example.com/', http as any).saveAnimalsOff(['bear', 'Bad Key!', '', 'elk']);
    expect(calls[0].url).toBe('https://forecast.example.com/web/api/admin/settings');
    expect(calls[0].body).toEqual({ species_off: ['bear', 'elk'] });
    expect(calls[0].o.headers).toEqual({ Accept: 'application/json', 'X-CheapHunter-Shell': '1' });
    expect(JSON.stringify(calls[0].o.headers)).not.toMatch(/authorization|bearer/i);
  });
});

describe('Advanced', () => {
  const pick = (key: string) => ADVANCED_FIELDS.find((f) => f.key === key) as Extract<AdvancedField, { kind: 'pick' }>;

  test.each(JUNK)('junk %j: every value "not known", recount "Not run yet."', (raw) => {
    const a = normalizeAdvanced(raw);
    for (const f of ADVANCED_FIELDS) expect(a.values[f.key]).toBeNull();
    expect(a.recount).toEqual({ pending: false, last: null });
    expect(recountLine(a.recount, () => 'x')).toBe('Not run yet.');
  });

  test('wrong types and values outside the server’s own limits are "not known", never shown as a number', () => {
    const a = normalizeAdvanced({
      values: { poll_minutes: 0, visit_gap_minutes: '15', min_animal_conf: 1.5, repeat_filter: 'true', photo_reads: -1, thumb_warmup: 1, thumb_warmup_mb_s: NaN },
      recount: { pending: 1, last: { at: 'Feb 30', photos: -5, changed: 'x', requeued: null, full: 'no' } },
    });
    for (const f of ADVANCED_FIELDS) expect(a.values[f.key]).toBeNull();
    expect(a.recount.pending).toBe(false);
    expect(a.recount.last).toEqual({ at: null, photos: 0, changed: 0, requeued: 0, full: true });
    expect(recountLine(a.recount, () => 'never called')).toBe('Last run: 0 photos checked, 0 changed.');
  });

  test('good values come through, edges included', () => {
    const a = normalizeAdvanced({
      values: { poll_minutes: 1440, visit_gap_minutes: 1, min_animal_conf: 0.05, repeat_filter: false, photo_reads: 0, thumb_warmup: true, thumb_warmup_mb_s: 100, lat: 33.3, source: 'local:/photos' },
      recount: { pending: true, last: null },
    });
    expect(a.values).toEqual({ poll_minutes: 1440, visit_gap_minutes: 1, min_animal_conf: 0.05, repeat_filter: false, photo_reads: 0, thumb_warmup: true, thumb_warmup_mb_s: 100, new_pages: null });
    expect(Object.keys(a.values)).not.toContain('lat');
    expect(recountLine(a.recount, () => '')).toMatch(/^Recount waiting/);
  });

  test('every number is picked from a list inside the server’s limits, in plain words; no typed formats', () => {
    for (const f of ADVANCED_FIELDS) {
      expect(f.label.length).toBeGreaterThan(3);
      expect(f.help.length).toBeGreaterThan(10);
      if (f.kind !== 'pick') continue;
      expect(f.choices.length).toBeGreaterThan(3);
      for (const c of f.choices) {
        expect(c).toBeGreaterThanOrEqual(f.min);
        expect(c).toBeLessThanOrEqual(f.max);
        expect(f.say(c)).not.toMatch(/NaN|undefined/);
      }
      expect([...f.choices].sort((a, b) => a - b)).toEqual(f.choices);
    }
    expect(pick('poll_minutes').say(1)).toBe('Every 1 min');
    expect(pick('poll_minutes').say(60)).toBe('Every 1 hour');
    expect(pick('poll_minutes').say(1440)).toBe('Every 24 hours');
    expect(pick('visit_gap_minutes').say(90)).toBe('1 h 30 min');
    expect(pick('min_animal_conf').say(0.2)).toBe('20% sure');
    expect(pick('min_animal_conf').say(0.15)).toBe('15% sure');
    expect(pick('photo_reads').say(0)).toBe('Automatic');
    expect(pick('thumb_warmup_mb_s').say(0.5)).toBe('0.5 MB/s');
  });

  test('a value the list doesn’t have (set somewhere else) is added in order, not lost or changed', () => {
    const f = pick('visit_gap_minutes');
    expect(choicesFor(f, 15).map((c) => c.value)).toEqual(f.choices);
    expect(choicesFor(f, null).map((c) => c.value)).toEqual(f.choices);
    const odd = choicesFor(f, 7);
    expect(odd.map((c) => c.value)).toEqual([1, 2, 5, 7, 10, 15, 20, 30, 45, 60, 90, 120, 180]);
    expect(odd.find((c) => c.value === 7)?.label).toBe('7 min');
    expect(choicesFor(pick('min_animal_conf'), 0.33).find((c) => c.value === 0.33)?.label).toBe('33% sure');
  });

  test('the recount line names what happened', () => {
    const when = (ts: string) => `on ${ts.slice(0, 10)}`;
    expect(recountLine({ pending: false, last: { at: '2026-12-25T18:49:00', photos: 1718, changed: 1, requeued: 3, full: false } }, when)).toBe(
      'Last run on 2026-12-25: 1,718 photos checked, 1 changed, 3 sent back to be checked again (new photos only).',
    );
    expect(recountLine({ pending: false, last: { at: null, photos: 1, changed: 0, requeued: 0, full: true } }, when)).toBe('Last run: 1 photo checked, 0 changed.');
  });

  test('saving one setting sends just that one and reads the answer through the same checks', async () => {
    const put = vi.fn(async () => ({ values: { visit_gap_minutes: 30, poll_minutes: 'junk' }, recount: { pending: true } }));
    const c = createAdminClient('https://forecast.example.com', { getJson: vi.fn(), postJson: vi.fn(), deleteJson: vi.fn(), putJson: put } as any);
    const now = await c.saveAdvanced('visit_gap_minutes', 30);
    expect(put.mock.calls[0].slice(0, 2)).toEqual(['https://forecast.example.com/web/api/admin/settings', { visit_gap_minutes: 30 }]);
    expect(now.values.visit_gap_minutes).toBe(30);
    expect(now.values.poll_minutes).toBeNull();
    expect(now.recount.pending).toBe(true);
  });
});

describe('where they live', () => {
  test('Animals, Advanced and Connect your phone open in the new pages, owner-only', () => {
    for (const id of ['animals', 'advanced', 'phone']) {
      const s = SERVER_SECTIONS.find((x) => x.id === id);
      expect(s?.to).toBe(`/settings/${id}`);
      expect(routes.find((r) => r.path === s?.to)?.meta).toEqual({ admin: true });
    }
  });

  test('only owner routes of the server’s own pages are called, each once in the list', () => {
    expect(new Set(ADMIN_ROUTES).size).toBe(ADMIN_ROUTES.length);
    for (const r of ADMIN_ROUTES) expect(r).toMatch(/^(GET|PUT|POST|DELETE) \/web\/api\/(admin\/|pairing\/code|devices)/);
    // the admin key is never fetched into the page: the route that returns it isn't called at all
    expect(ADMIN_ROUTES).not.toContain('GET /web/api/pairing');
  });
});
