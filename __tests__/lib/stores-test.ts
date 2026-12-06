jest.mock('expo-file-system', () => ({
  Paths: { document: { uri: 'file:///data/user/0/com.cheaphunter.app/files/' } },
  File: class {},
  Directory: class {},
}));

import { BASEMAPS, buildStyle, estimateTiles, LABEL_FONT, MIN_OFFLINE_ZOOM } from '../../src/lib/basemaps';
import { useMapBus } from '../../src/lib/mapBus';
import { CONTACT_STATUSES, iconFor, WAYPOINT_ICONS } from '../../src/lib/markups';
import { useSettings } from '../../src/lib/settings';

describe('basemaps', () => {
  test.each(BASEMAPS.map((b) => [b.id, b] as const))('%s style draws local tiles over online tiles', (id) => {
    const style = buildStyle(id);
    expect(style.version).toBe(8);
    expect(style.layers.map((l) => l.id)).toEqual(['background', 'basemap-online', 'basemap-offline']);
    const online = style.sources['basemap-online'] as any;
    const offline = style.sources['basemap-offline'] as any;
    expect(online.tiles[0]).toMatch(/^https:\/\/basemap\.nationalmap\.gov\/.+\{z\}\/\{y\}\/\{x\}$/);
    expect(offline.tiles[0]).toBe(`file:///data/user/0/com.cheaphunter.app/files/tiles/${id}/{z}/{x}/{y}.t`);
    expect(offline.maxzoom).toBe(online.maxzoom);
  });

  test('glyphs point at the bundled font on disk', () => {
    expect(buildStyle('topo').glyphs).toBe('file:///data/user/0/com.cheaphunter.app/files/glyphs/{fontstack}/{range}.pbf');
    expect(LABEL_FONT).toEqual(['OpenSansSemibold']);
  });

  test('unknown basemap id falls back to topo', () => {
    expect((buildStyle('nope' as any).sources['basemap-online'] as any).tiles[0]).toContain('USGSTopo');
  });

  test('estimateTiles scales with zoom and number of basemaps', () => {
    const b: [number, number, number, number] = [-85.5, 35.8, -85.2, 36.0];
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
  beforeEach(() => useMapBus.setState({ flyTarget: null, selectedKey: null, searchPin: null, dataVersion: 0 }));

  test('flyTo stamps a time and selects the requested parcel', () => {
    useMapBus.getState().flyTo({ center: [-85.36, 35.918], zoom: 16, selectKey: 'tn:1' });
    const s = useMapBus.getState();
    expect(s.flyTarget).toMatchObject({ center: [-85.36, 35.918], zoom: 16 });
    expect(typeof s.flyTarget!.ts).toBe('number');
    expect(s.selectedKey).toBe('tn:1');
  });

  test('flyTo without a key clears the selection', () => {
    useMapBus.getState().select('nc:1');
    useMapBus.getState().flyTo({ center: [0, 0] });
    expect(useMapBus.getState().selectedKey).toBeNull();
  });

  test('bumpData increments; search pin set/clear', () => {
    useMapBus.getState().bumpData();
    useMapBus.getState().bumpData();
    expect(useMapBus.getState().dataVersion).toBe(2);
    useMapBus.getState().setSearchPin({ coord: [1, 2], label: 'x' });
    expect(useMapBus.getState().searchPin).toEqual({ coord: [1, 2], label: 'x' });
    useMapBus.getState().setSearchPin(null);
    expect(useMapBus.getState().searchPin).toBeNull();
  });
});

describe('settings store', () => {
  test('sensible hunting defaults', () => {
    const s = useSettings.getState();
    expect(s).toMatchObject({ basemap: 'topo', units: 'imperial', coordFormat: 'dd', autoCache: true, shootingOffsetMin: 30, showParcels: true, showPublicLand: true });
    expect(s.enabledSources).toEqual({});
  });

  test('set merges a patch', () => {
    useSettings.getState().set({ units: 'metric' });
    expect(useSettings.getState().units).toBe('metric');
    expect(useSettings.getState().basemap).toBe('topo');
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
