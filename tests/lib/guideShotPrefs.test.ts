// The guide screenshot script merges its settings into the stored ones before each screen. A group that hides the demo
// spots, tracks and areas (the land cards) must not leave them hidden for the groups after it: the measure, track,
// scent cone, offline, facing, GPS and stacked-spot shots lost their spots that way.
import { describe, expect, it } from 'vitest';
import { basePrefs, MAP_LAYERS, nextPrefs } from '../../scripts/dev/guideShotPrefs.mjs';
import { DEFAULT_SETTINGS } from '../../src/lib/settings';

const CENTER = { lat: 36.08, lon: -84.864, zoom: 14 };

describe('guide screenshot settings', () => {
  it('BASE shows every demo layer and no property lines', () => {
    const base = basePrefs(CENTER);
    expect(base).toMatchObject({ showWaypoints: true, showTracks: true, showShapes: true, showParcels: false });
    expect(base.lastCenter).toEqual([CENTER.lon, CENTER.lat]);
    expect(base.lastZoom).toBe(CENTER.zoom);
  });

  it('a group that hides the spots does not hide them for the next group', () => {
    let stored: Record<string, unknown> = {};
    stored = nextPrefs(stored, CENTER, { showParcels: true, showWaypoints: false, showTracks: false, showShapes: false });
    expect(stored.showWaypoints).toBe(false);
    stored = nextPrefs(stored, CENTER);
    expect(stored).toMatchObject({ ...MAP_LAYERS, showParcels: false });
  });

  it('a patch still wins for its own screen', () => {
    expect(nextPrefs({}, CENTER, { lastZoom: 17.5, basemap: 'imagery' })).toMatchObject({ lastZoom: 17.5, basemap: 'imagery', showWaypoints: true });
  });

  it('uses the app setting names', () => {
    for (const k of Object.keys(basePrefs(CENTER))) expect(DEFAULT_SETTINGS).toHaveProperty(k);
  });
});
