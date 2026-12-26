import { BASEMAPS, buildStyle, estimateTiles, LABEL_FONT, MIN_OFFLINE_ZOOM } from '../../src/lib/basemaps';
import { mapBus } from '../../src/lib/mapBus';
import { CONTACT_STATUSES, iconFor, WAYPOINT_ICONS } from '../../src/lib/markups';
import { DEFAULT_SETTINGS, loadSettings, settings, setSettings, settingsLoaded } from '../../src/lib/settings';
import { Preferences } from '@capacitor/preferences';

describe('basemaps', () => {
  test.each(BASEMAPS.map((b) => [b.id, b] as const))('%s style loads tiles through the offline-first protocol', (id, bm) => {
    expect(bm.url).toMatch(/^https:\/\/basemap\.nationalmap\.gov\/.+\{z\}\/\{y\}\/\{x\}$/);
    const style = buildStyle(id);
    expect(style.version).toBe(8);
    expect(style.layers.map((l) => l.id)).toEqual(['background', 'basemap']);
    const src = style.sources.basemap as any;
    expect(src.tiles[0]).toBe(`chtile://${id}/{z}/{x}/{y}`);
    expect(src.maxzoom).toBe(16);
  });

  test('glyphs point at the font bundled with the app', () => {
    expect(buildStyle('topo', 'https://localhost').glyphs).toBe('https://localhost/glyphs/{fontstack}/{range}.pbf');
    expect(LABEL_FONT).toEqual(['OpenSansSemibold']);
  });

  test('unknown basemap id falls back to topo', () => {
    expect((buildStyle('nope' as any).sources.basemap as any).tiles[0]).toBe('chtile://topo/{z}/{x}/{y}');
  });

  test('estimateTiles scales with zoom and number of basemaps', () => {
    const b: [number, number, number, number] = [-88.9, 35.3, -88.6, 35.5];
    const one14 = estimateTiles(b, 14, ['topo']);
    const one16 = estimateTiles(b, 16, ['topo']);
    const two14 = estimateTiles(b, 14, ['topo', 'imagery']);
    expect(one16.tiles).toBeGreaterThan(one14.tiles * 10);
    expect(two14.tiles).toBe(one14.tiles * 2);
    expect(two14.mb).toBeGreaterThan(one14.mb);
    expect(estimateTiles(b, 14, []).tiles).toBe(0);
    expect(MIN_OFFLINE_ZOOM).toBe(6);
  });
});

describe('mapBus store', () => {
  beforeEach(() => Object.assign(mapBus, { flyTarget: null, selectedKey: null, searchPin: null, dataVersion: 0 }));

  test('flyTo stamps a time and selects the requested parcel', () => {
    mapBus.flyTo({ center: [-88.26, 35.57], zoom: 16, selectKey: 'tn:1' });
    const s = mapBus;
    expect(s.flyTarget).toMatchObject({ center: [-88.26, 35.57], zoom: 16 });
    expect(typeof s.flyTarget!.ts).toBe('number');
    expect(s.selectedKey).toBe('tn:1');
  });

  test('flyTo without a key clears the selection', () => {
    mapBus.select('nc:1');
    mapBus.flyTo({ center: [0, 0] });
    expect(mapBus.selectedKey).toBeNull();
  });

  test('bumpData increments; search pin set/clear', () => {
    mapBus.bumpData();
    mapBus.bumpData();
    expect(mapBus.dataVersion).toBe(2);
    mapBus.setSearchPin({ coord: [1, 2], label: 'x' });
    expect(mapBus.searchPin).toEqual({ coord: [1, 2], label: 'x' });
    mapBus.setSearchPin(null);
    expect(mapBus.searchPin).toBeNull();
  });
});

describe('settings store', () => {
  // the store is the app's, kept between tests: each starts from the defaults, in any order (another test's
  // "metric" used to be read as the default)
  beforeEach(() => Object.assign(settings, structuredClone(DEFAULT_SETTINGS)));

  test('sensible hunting defaults', () => {
    const s = settings;
    expect(s).toMatchObject({ basemap: 'topo', units: 'imperial', coordFormat: 'dd', autoCache: true, shootingOffsetMin: 30, showParcels: true, showPublicLand: true });
    expect(s.enabledSources).toEqual({});
  });

  test('set merges a patch', () => {
    setSettings({ units: 'metric' });
    expect(settings.units).toBe('metric');
    expect(settings.basemap).toBe('topo');
  });

  test('settings are saved and come back after a restart', async () => {
    await loadSettings();
    expect(settingsLoaded.value).toBe(true);
    setSettings({ units: 'metric', acceptedDisclaimerVersion: 1 });
    await vi.waitFor(async () => expect(JSON.parse((await Preferences.get({ key: 'cheaphunter-settings' })).value!).units).toBe('metric'));
    Object.assign(settings, structuredClone(DEFAULT_SETTINGS)); // a restart: not the defaults' own objects
    await loadSettings();
    expect(settings.units).toBe('metric');
    expect(settings.acceptedDisclaimerVersion).toBe(1);
    expect(settings.basemap).toBe('topo');
  });
});

describe('markups constants', () => {
  test('waypoint icon ids are unique and iconFor falls back to the pin', () => {
    const ids = WAYPOINT_ICONS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(iconFor('stand').label).toBe('Tree Stand');
    expect(iconFor('does-not-exist').id).toBe('pin');
  });

  test('contact statuses include the full outreach funnel', () => {
    expect(CONTACT_STATUSES.map((c) => c.id)).toEqual(['none', 'letter', 'called', 'pending', 'granted', 'denied']);
  });
});
