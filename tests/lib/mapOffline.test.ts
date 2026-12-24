// The map says when it has no signal (the Offline pill), rather than just going blank: when the phone has no
// connection, or when map tiles keep failing with none loading (connected, but no internet).
import { readFileSync } from 'node:fs';
import { mapNet, OFFLINE_TEXT, offlineState, TILE_FAILS_OFFLINE, tileResult, watchConnection } from '../../src/lib/mapOffline';

beforeEach(() => {
  mapNet.online = true;
  mapNet.tileFails = 0;
});

test('no connection: offline; tiles failing in a row: no map signal; one tile loading clears it', () => {
  expect(offlineState()).toBeNull();
  mapNet.online = false;
  expect(offlineState()).toBe('offline');
  mapNet.online = true;
  for (let i = 0; i < TILE_FAILS_OFFLINE - 1; i++) tileResult(false);
  expect(offlineState()).toBeNull(); // a few missing tiles aren't "offline"
  tileResult(false);
  expect(offlineState()).toBe('tiles');
  tileResult(true);
  expect(offlineState()).toBeNull();
  expect(OFFLINE_TEXT.offline).toMatch(/Offline/);
  expect(OFFLINE_TEXT.tiles).toMatch(/downloaded areas/);
});

test("follows the phone's online and offline events; back online forgets the failed tiles", () => {
  watchConnection();
  watchConnection(); // once only
  window.dispatchEvent(new Event('offline'));
  expect(mapNet.online).toBe(false);
  mapNet.tileFails = 9;
  window.dispatchEvent(new Event('online'));
  expect(mapNet).toMatchObject({ online: true, tileFails: 0 });
});

test('the main map counts its basemap tiles, shows the pill (to the downloaded areas), and land data waits for a connection', () => {
  const map = readFileSync('src/views/MapPage.vue', 'utf8');
  expect(map).toMatch(/m\.on\('error', \(e: any\) => \{\s*if \(e\?\.sourceId === 'basemap'\) tileResult\(false\);/);
  expect(map).toMatch(/m\.on\('data', \(e: any\) => \{\s*if \(e\?\.sourceId === 'basemap' && e\.dataType === 'source' && e\.tile\) tileResult\(true\);/);
  expect(map).toContain(`<button v-if="netState" class="pill offline" data-test="offline-pill" @click="router.push('/downloads')">`);
  const land = readFileSync('src/composables/useLandFeatures.ts', 'utf8');
  expect(land).toContain("navigator.onLine === false) return;");
  expect(land).toContain("window.addEventListener('online', onOnline)");
});

// The offline-area estimate speaks the user's units and leaves out tile counts.
import { offlineEstimateText } from '../../src/lib/mapOffline';
describe('offlineEstimateText', () => {
  it('uses acres, then square miles, in imperial', () => {
    expect(offlineEstimateText(1, 3.24, 'imperial')).toBe('About 247 acres · about 3.2 MB, plus land data');
    expect(offlineEstimateText(100, 42, 'imperial')).toBe('About 39 sq mi · about 42 MB, plus land data');
    expect(offlineEstimateText(100, 42, 'imperial')).not.toMatch(/tile|km/);
  });
  it('uses hectares, then km², in metric', () => {
    expect(offlineEstimateText(0.5, 1, 'metric')).toBe('About 50 ha · about 1.0 MB, plus land data');
    expect(offlineEstimateText(12, 1, 'metric')).toBe('About 12 km² · about 1.0 MB, plus land data');
  });
});

describe('Offline maps storage line', () => {
  it('counts with plain, correctly plural words', () => {
    const src = readFileSync('src/views/DownloadsPage.vue', 'utf8');
    expect(src).not.toMatch(/public land units/);
    expect(src).toMatch(/plural\(stats\.pub \?\? 0, 'public land area'\)/);
  });
});
