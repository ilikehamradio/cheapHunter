// The server shell (src/server): its in-memory store, its navigation, and the build check that keeps phone-only code
// (map, land, parcels, contacts, SQLite, third-party hosts) out of what the forecast server serves.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kvDeletePrefix, kvGet, kvKeys, kvRename, kvSet, kvTrimPrefix, resetShimKvForTests } from '../../src/server/shims/db';
import { isTopLevel, hashRoute, SERVER_SECTIONS, TABS, tabsFor } from '../../src/server/nav';
import { bootFailedHtml } from '../../src/server/bootFailed';
// @ts-expect-error: a plain .mjs build script
import { check, FORBIDDEN_MODULES } from '../../scripts/build/checkServerBundle.mjs';

describe('in-memory store (no database in the browser)', () => {
  beforeEach(() => resetShimKvForTests());

  test('get, set, keys newest first, trim, delete by prefix', async () => {
    expect(await kvGet('nope')).toBeNull();
    await kvSet('fc:a', { n: 1 });
    await kvSet('fc:b', { n: 2 });
    await kvSet('other', 3);
    expect((await kvGet<{ n: number }>('fc:a'))?.value).toEqual({ n: 1 });
    expect(await kvKeys('fc:')).toEqual(['fc:b', 'fc:a']);
    await kvSet('fc:a', { n: 9 });
    expect(await kvKeys('fc:')).toEqual(['fc:a', 'fc:b']);
    await kvTrimPrefix('fc:', 1);
    expect(await kvKeys('fc:')).toEqual(['fc:a']);
    await kvTrimPrefix('fc:', -5);
    expect(await kvKeys('fc:')).toEqual([]);
    await kvDeletePrefix('oth');
    expect(await kvGet('other')).toBeNull();
  });

  test('undefined is kept as null; values are copies, not shared objects', async () => {
    await kvSet('u', undefined);
    expect((await kvGet('u'))?.value).toBeNull();
    const o = { a: 1 };
    await kvSet('o', o);
    o.a = 2;
    expect((await kvGet<{ a: number }>('o'))?.value).toEqual({ a: 1 });
  });

  test('rename keeps the newer copy, like the phone database', async () => {
    await kvSet('old', 'first');
    await kvSet('new', 'second');
    await kvRename('old', 'new');
    expect((await kvGet('new'))?.value).toBe('second');
    expect(await kvGet('old')).toBeNull();
    await kvSet('new2', 'a');
    await kvSet('old2', 'b');
    await kvRename('old2', 'new2');
    expect((await kvGet('new2'))?.value).toBe('b');
    await kvRename('missing', 'x');
    expect(await kvGet('x')).toBeNull();
  });
});

describe('navigation', () => {
  test('five main screens with plain names; a guest has no Gallery, and without the season no Season log or Patterns', () => {
    expect(TABS.map((t) => t.label)).toEqual(['This week', 'Season log', 'Gallery', 'Patterns', 'Settings']);
    expect(tabsFor(true, true, true)).toHaveLength(5);
    expect(tabsFor(true, true, false).map((t) => t.label)).toEqual(['This week', 'Season log', 'Patterns', 'Settings']);
    expect(tabsFor(false, false, false).map((t) => t.path)).toEqual(['/forecast', '/account']);
  });

  test('main screens show the bar, others a back arrow (trailing slash or not)', () => {
    expect(isTopLevel('/forecast')).toBe(true);
    expect(isTopLevel('/forecast/')).toBe(true);
    expect(isTopLevel('/patterns')).toBe(true);
    expect(isTopLevel('/forecast/share')).toBe(false);
    expect(isTopLevel('/signin')).toBe(false);
    expect(isTopLevel('')).toBe(false);
  });

  test('the server Settings sections match the server web app, each with a plain line under it', () => {
    expect(SERVER_SECTIONS.map((s) => s.id)).toEqual(['phone', 'status', 'photos', 'cameras', 'location', 'animals', 'sharing', 'backup', 'advanced']);
    for (const s of SERVER_SECTIONS) expect(s.sub.length).toBeGreaterThan(5);
  });
});

describe('addresses in the # form', () => {
  test('a tab or Settings section opens its screen; anything else is left alone', () => {
    expect(hashRoute('#settings/location')).toBe('/settings/location');
    expect(hashRoute('#settings/photos')).toBe('/settings/photos');
    expect(hashRoute('#settings/nosuch')).toBe('/account');
    expect(hashRoute('#settings')).toBe('/account');
    expect([hashRoute('#teach'), hashRoute('#log'), hashRoute('#bucks'), hashRoute('#upload')]).toEqual(['/teach', '/forecast/season', '/photos', '/forecast/upload']);
    for (const junk of ['', '#', '#x', '#settings/../../x', '#SETTINGS', '#settings/' + 'a'.repeat(200), 'settings/location', '#__proto__', '#constructor']) expect([junk, hashRoute(junk)]).toEqual([junk, junk.startsWith('#settings/') && junk.length <= 60 ? '/account' : null]);
    expect(hashRoute(7 as unknown as string)).toBeNull();
  });
});

describe('start-up failure page', () => {
  test('the reason is escaped and cut short, with what to do', () => {
    const h = bootFailedHtml('<img src=x onerror=alert(1)>' + 'x'.repeat(1000));
    expect(h).not.toContain('<img');
    expect(h).toContain('&#60;img');
    expect(h.length).toBeLessThan(1200);
    expect(h).toContain('href="/"');
  });
});

describe('bundle check', () => {
  const dist = (modules: string[], files: Record<string, string> = {}) => {
    const d = mkdtempSync(join(tmpdir(), 'chf-shell-'));
    mkdirSync(join(d, 'assets'));
    writeFileSync(join(d, '.modules'), modules.join('\n'));
    writeFileSync(join(d, 'index.html'), '<div id="app"></div>');
    for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t);
    return d;
  };

  test('a clean build passes', () => {
    const d = dist(['/x/src/lib/forecastServer.ts', '/x/src/views/ForecastPage.vue', '/x/node_modules/vue/dist/vue.js'], {
      'assets/a.js': 'fetch("/api/v1/forecast"); const credit = "https://open-meteo.com/"',
    });
    expect(check(d).hits).toEqual([]);
  });

  test.each([
    '/x/src/lib/landData.ts',
    '/x/src/lib/parcelLand.ts',
    '/x/src/lib/db.ts',
    '/x/src/lib/sources.ts',
    '/x/src/map/layers.ts',
    '/x/src/views/ContactsPage.vue',
    '/x/src/views/ParcelPage.vue?vue&type=script',
    '/x/src/components/OfficialRecordButton.vue',
    '/x/node_modules/maplibre-gl/dist/maplibre-gl.js',
    '/x/node_modules/jeep-sqlite/dist/index.js',
    '/x/node_modules/@capacitor-community/sqlite/dist/plugin.js',
  ])('%s fails the build', (m) => {
    expect(check(dist([m])).hits.length).toBeGreaterThan(0);
  });

  test('a third-party host, a wasm file or a missing module list fails the build', () => {
    expect(check(dist([], { 'assets/a.js': 'fetch("https://services.arcgis.com/x")' })).hits.join()).toContain('arcgis');
    expect(check(dist([], { 'assets/a.js': '"https://api.weather.gov/points"' })).hits.join()).toContain('weather.gov');
    expect(check(dist([], { 'assets/sql.wasm': 'x' })).hits.join()).toContain('WebAssembly');
    const d = mkdtempSync(join(tmpdir(), 'chf-shell-'));
    expect(check(d).hits.join()).toContain('missing');
  });

  test('settings names that merely mention land do not trip it (only modules count)', () => {
    expect(check(dist([], { 'assets/a.js': '{showPublicLand:!0,showParcels:!0}' })).hits).toEqual([]);
    expect(FORBIDDEN_MODULES.length).toBeGreaterThan(3);
  });
});

describe('Status rows', () => {
  test.each([{}, { queue: 'x' }, { queue: { done: -1, pending: NaN, errors: 'many' } }, { data_as_of: 'Feb 30', forecast_built_at: 12 }])('junk %j: no crash, no NaN', async (raw) => {
    const { statusRows } = await import('../../src/server/status');
    const rows = statusRows(raw as any);
    expect(rows.map((r) => r.key)).toEqual(['done', 'newest', 'built']);
    expect(rows.find((r) => r.key === 'done')?.value).toBe('?');
    expect(rows.find((r) => r.key === 'newest')?.value).toBe('not yet');
    expect(JSON.stringify(rows)).not.toContain('NaN');
  });

  test('problems are named, flagged and lead to the fix', async () => {
    const { statusRows } = await import('../../src/server/status');
    const rows = statusRows({
      queue: { done: 1718, pending: 12, errors: 2 },
      data_as_of: '2026-12-25T18:49:00',
      source_text: 'Folder on this server',
      source_problem: "Can't reach the NAS",
      detector_installed: false,
      location_set: false,
    } as any);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.done.value).toBe('1,718');
    expect(by.pending).toMatchObject({ value: '12', sub: 'They wait for the animal models.' });
    expect(by.errors).toMatchObject({ warn: true });
    expect(by.errors.fix).toBeUndefined(); // there's no list to open
    expect(by.source).toMatchObject({ value: 'Problem', sub: "Can't reach the NAS", warn: true });
    expect(by.detector).toMatchObject({ value: 'Not yet', fix: '#models' });
    expect(by.location).toMatchObject({ value: 'Not set', fix: '#settings/location' });
    expect(by.newest.value).toMatch(/Dec 25/);
  });

  test('a photo source that isn’t supported any more, as the server sends it: the message is shown', async () => {
    const { statusRows } = await import('../../src/server/status');
    const { normalizeSources } = await import('../../src/server/photos');
    const source_problem = { service: 'Dropbox', action: 'remove', provider: '', message: 'Dropbox is no longer supported.' };
    const row = statusRows({ queue: {}, source_text: 'Dropbox', source_problem } as any).find((r) => r.key === 'source');
    expect(row).toMatchObject({ value: 'Problem', sub: 'Dropbox is no longer supported.', warn: true });
    expect(normalizeSources({ source_problem }).problem).toBe('Dropbox is no longer supported.');
    expect(normalizeSources({ source_problem: null }).problem).toBe('');
  });
});

describe('best-sit card in the shell', () => {
  test('is the app’s own BestSitCard, always in look B (one button with a ›), props and the tap passing through', async () => {
    const { mount } = await import('@vue/test-utils');
    const Shim = (await import('../../src/server/shims/BestSitCard.vue')).default;
    const Real = (await import('../../src/components/BestSitCard.vue')).default;
    const onSelect = vi.fn();
    const w = mount(Shim as any, { props: { rank: 1, day: 'Thu, Dec 31', time: '7–9 AM', see: 'See Thursday morning ›', pct: 53, onSelect } });
    const card = w.findComponent(Real as any);
    expect(card.exists()).toBe(true);
    expect(card.props('chevron')).toBe(true);
    expect(card.props('pct')).toBe(53);
    expect(w.text()).toContain('53%');
    await w.find('[data-test=win]').trigger('click');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
