/**
 * Reads parcels/public land for the current viewport from SQLite and, when
 * online with auto-cache on, fills in missing areas from the government
 * services (which then stay available offline).
 */
import { computed, onScopeDispose, reactive, shallowRef, watch } from 'vue';
import { featuresInBbox, type FeatureRow } from '../lib/db';
import { DATA_TILE_Z, tilesForBbox } from '../lib/geo';
import { allSources, sourcesForBbox, syncLandData } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { publicShade, type ShadeInput } from '../lib/landShade';
import { contactStatusMap } from '../lib/markups';
import { settings } from '../lib/settings';
import type { Bbox } from '../lib/sources';

export const MIN_DATA_ZOOM = 10;
export const MIN_FETCH_ZOOM = 13;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const geomCache = new Map<string, GeoJSON.Geometry>();
function geometryOf(r: FeatureRow) {
  let g = geomCache.get(r.key);
  if (!g) {
    g = JSON.parse(r.geom) as GeoJSON.Geometry;
    if (geomCache.size > 15000) geomCache.delete(geomCache.keys().next().value!);
    geomCache.set(r.key, g);
  }
  return g;
}

export type LandStatus = { loading: boolean; fetching: boolean; message: string | null; count: number };

/**
 * A square around the view's center, `scale` × the view's half-diagonal in every direction. The
 * map turns in heading-up mode, and a turned view's bounding box is much wider (about 2.3× on a
 * tall phone at 45°); a square that covers the view at any rotation means turning never reloads.
 */
function padBbox(b: Bbox, scale: number, minDeg: number): Bbox {
  const cx = (b[0] + b[2]) / 2;
  const cy = (b[1] + b[3]) / 2;
  const k = Math.cos((cy * Math.PI) / 180) || 1; // a degree of longitude is shorter than one of latitude
  const r = Math.max(Math.hypot(((b[2] - b[0]) / 2) * k, (b[3] - b[1]) / 2) * scale, minDeg);
  return [cx - r / k, cy - r, cx + r / k, cy + r];
}
const contains = (outer: Bbox, inner: Bbox) => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];

export function useLandFeatures() {
  const fc = shallowRef<GeoJSON.FeatureCollection>(EMPTY);
  const status = reactive<LandStatus>({ loading: false, fetching: false, message: null, count: 0 });
  let readSeq = 0;
  let readTimer: ReturnType<typeof setTimeout> | undefined;
  let fetchTimer: ReturnType<typeof setTimeout> | undefined;
  let spinTimer: ReturnType<typeof setTimeout> | undefined;

  const wantsLand = computed(() => settings.showParcels || settings.showPublicLand);
  const active = computed(() => !!mapBus.bounds && wantsLand.value && mapBus.zoom >= MIN_DATA_ZOOM);

  /**
   * What's on the map was read for a padded area around the view. Walking or small pans stay
   * inside it, so nothing is re-read (and the property lines don't redraw) until the view leaves it.
   */
  let loaded: { bbox: Bbox; sig: string } | null = null;
  let shownSig = '';
  const readSig = (zoom: number) => [zoom < 12 ? 'low' : 'high', mapBus.dataVersion, settings.showParcels, settings.showPublicLand].join('|');

  // 1) read from SQLite
  watch(
    () => [active.value, mapBus.bounds, mapBus.zoom, mapBus.dataVersion, settings.showParcels, settings.showPublicLand] as const,
    () => {
      if (!active.value || !mapBus.bounds) {
        clearTimeout(readTimer);
        readSeq++;
        loaded = null;
        shownSig = '';
        fc.value = EMPTY;
        status.loading = false;
        status.count = 0;
        status.message = mapBus.bounds && wantsLand.value ? 'Zoom in to see land ownership' : null;
        return;
      }
      const zoom = mapBus.zoom;
      const sig = readSig(zoom);
      status.message = settings.showParcels && zoom < 12 ? 'Zoom in to see property lines' : null;
      if (loaded && loaded.sig === sig && contains(loaded.bbox, mapBus.bounds)) return;
      clearTimeout(readTimer);
      const seq = ++readSeq;
      const view = mapBus.bounds;
      const bounds = padBbox(view, 1.5, 0.004);
      const center: [number, number] = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
      readTimer = setTimeout(async () => {
        status.loading = true;
        const limit = zoom < 12 ? 1500 : 6000;
        const [rows, contacts] = await Promise.all([featuresInBbox(bounds, limit, center), contactStatusMap()]);
        if (seq !== readSeq) return;
        // hit the limit: the far edge of the padded area may be missing records, so re-read sooner
        loaded = { bbox: rows.length >= limit ? padBbox(view, 1.05, 0) : bounds, sig };
        status.loading = false;
        const features: GeoJSON.Feature[] = [];
        const publicRecords: ShadeInput[] = [];
        for (const r of rows) {
          if (r.kind === 'parcel' && (!settings.showParcels || zoom < 12)) continue;
          if (r.kind === 'public' && !settings.showPublicLand) continue;
          if (r.kind === 'public') publicRecords.push({ key: r.key, cls: r.cls ?? 'other', geometry: geometryOf(r) });
          features.push({
            type: 'Feature',
            geometry: geometryOf(r),
            properties: {
              key: r.key,
              kind: r.kind,
              owner: r.kind === 'public' ? r.unit_name || r.owner || '' : '', // map label: public land only
              cls: r.cls ?? 'other',
              access: r.access ?? '',
              contact: contacts[r.key] ?? '',
              acres: r.acres ? Math.round(r.acres * 10) / 10 : 0,
            },
          });
        }
        // same records as already shown: leave the map alone (re-setting the data redraws every line)
        const shown = features.map((f) => `${f.properties!.key}:${f.properties!.contact}`).join(',');
        if (shown === shownSig) return;
        shownSig = shown;
        // shading for public land, drawn once per spot however many records overlap there
        features.unshift(...publicShade(publicRecords));
        fc.value = { type: 'FeatureCollection', features };
        status.count = features.length - features.filter((f) => f.properties?.kind === 'public-shade').length;
      }, 120);
    },
    { immediate: true },
  );

  // 2) fetch missing data while browsing (online only; failures are silent).
  // A fetch that's running is left to finish (moving the map used to abort and restart it every
  // second while walking); the same tiles aren't tried again for a couple of minutes.
  let fetchCtrl: AbortController | null = null;
  let fetchTiles = new Set<string>();
  let again = false;
  const tried = new Map<string, number>();
  const setFetching = (on: boolean) => {
    clearTimeout(spinTimer);
    // only show the spinner for a download that takes a while, so it doesn't blink
    if (on) spinTimer = setTimeout(() => (status.fetching = true), 600);
    else status.fetching = false;
  };
  function scheduleFetch(delay = 700) {
    clearTimeout(fetchTimer);
    fetchTimer = setTimeout(runFetch, delay);
  }
  async function runFetch() {
    const bounds = mapBus.bounds;
    if (!settings.autoCache || !bounds || mapBus.zoom < MIN_FETCH_ZOOM) return;
    // no connection at all: nothing to try (and no spinner); it runs again when the phone is back online
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const tiles = tilesForBbox(bounds, DATA_TILE_Z);
    if (tiles.length > 16) return;
    const keys = tiles.map((t) => `${t.x}/${t.y}`);
    const srcKey = JSON.stringify(settings.enabledSources);
    const now = Date.now();
    if (keys.every((k) => now - (tried.get(`${srcKey}|${k}`) ?? 0) < 120e3)) return;
    if (fetchCtrl) {
      // still downloading: carry on if it covers some of this view, else switch to the new spot
      if (keys.some((k) => fetchTiles.has(k))) {
        again = true;
        return;
      }
      fetchCtrl.abort();
    }
    for (const k of keys) tried.set(`${srcKey}|${k}`, now);
    const ctrl = new AbortController();
    fetchCtrl = ctrl;
    fetchTiles = new Set(keys);
    try {
      const sources = sourcesForBbox(await allSources(), bounds, settings.enabledSources);
      let changed = false;
      await syncLandData(bounds, sources, {
        signal: ctrl.signal,
        concurrency: 2,
        onProgress: (p) => {
          if (p.total === 0 || ctrl.signal.aborted) return;
          if (p.done) changed = true;
          setFetching(p.done < p.total);
        },
      });
      if (changed && !ctrl.signal.aborted) mapBus.bumpData();
    } catch {
      // offline or service down — local data is still shown
    } finally {
      if (fetchCtrl === ctrl) {
        fetchCtrl = null;
        setFetching(false);
        if (again) {
          again = false;
          scheduleFetch(200);
        }
      }
    }
  }
  watch(
    () => [mapBus.bounds, mapBus.zoom, settings.autoCache, settings.enabledSources] as const,
    () => scheduleFetch(),
    { deep: true },
  );
  // back online: fetch for the view now (it was skipped while offline)
  const onOnline = () => scheduleFetch(200);
  if (typeof window !== 'undefined') window.addEventListener('online', onOnline);

  onScopeDispose(() => {
    if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    clearTimeout(readTimer);
    clearTimeout(fetchTimer);
    clearTimeout(spinTimer);
    fetchCtrl?.abort();
  });

  return { fc, status };
}
