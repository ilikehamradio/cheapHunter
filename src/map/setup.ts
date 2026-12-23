/** One-time maplibre setup shared by every map in the app (the main map and the spot editor's mini map). */
import * as maplibregl from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { loadTile, TILE_PROTOCOL } from '../lib/basemaps';

let done = false;
/** The worker and the app's own tile protocol (offline tiles first, then the basemap's own service). */
export function ensureMapRuntime() {
  if (done) return;
  maplibregl.setWorkerUrl(mapWorkerUrl);
  maplibregl.addProtocol(TILE_PROTOCOL, async (params, ctrl) => ({ data: await loadTile(params.url, ctrl.signal) }));
  done = true;
}
