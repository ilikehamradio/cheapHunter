// Types for guideShotPrefs.mjs: only what the tests use.
type Center = { lat: number; lon: number; zoom: number };
type Prefs = Record<string, unknown>;
export declare const MAP_LAYERS: { showWaypoints: true; showTracks: true; showShapes: true };
export declare function basePrefs(center: Center): Prefs & { lastCenter: [number, number]; lastZoom: number };
export declare function nextPrefs(stored: Prefs, center: Center, patch?: Prefs): Prefs;
