/**
 * The settings the guide screenshot script (guide-screenshots.mjs) writes before it opens a screen: kept apart so the
 * tests can check them.
 *
 * The script merges these into the settings already stored, so anything one group turns off stays off for every group
 * after it unless BASE turns it back on. The map layers are listed here for that reason: the land group hides the demo
 * spots, tracks and areas for its land-card shots, and before they were in BASE every later map shot (measure, track,
 * scent cone, offline frame, facing cones, GPS pill, stacked spots) lost its demo spots.
 */
export const MAP_LAYERS = { showWaypoints: true, showTracks: true, showShapes: true };

/** Settings for every screen: the map location, light theme, topo map, no property lines, every demo layer shown. */
export function basePrefs(center) {
  return {
    acceptedDisclaimerVersion: 4, lastCenter: [center.lon, center.lat], lastZoom: center.zoom, lastBearing: 0,
    lastFollow: 'off', mapTurns: false, showParcels: false, appearance: 'light', basemap: 'topo', coordFormat: 'dd', units: 'imperial',
    ...MAP_LAYERS,
  };
}

/** The stored settings after one screen's patch: BASE over what was stored, then the patch for this screen only. */
export function nextPrefs(stored, center, patch = {}) {
  return { ...stored, ...basePrefs(center), ...patch };
}
