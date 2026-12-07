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

export function useLandFeatures() {
  const fc = shallowRef<GeoJSON.FeatureCollection>(EMPTY);
  const status = reactive<LandStatus>({ loading: false, fetching: false, message: null, count: 0 });
  let fetchCtrl: AbortController | null = null;
  let readSeq = 0;
  let readTimer: ReturnType<typeof setTimeout> | undefined;
  let fetchTimer: ReturnType<typeof setTimeout> | undefined;

  const wantsLand = computed(() => settings.showParcels || settings.showPublicLand);
  const active = computed(() => !!mapBus.bounds && wantsLand.value && mapBus.zoom >= MIN_DATA_ZOOM);

  // 1) read from SQLite
  watch(
    () => [active.value, mapBus.bounds, mapBus.zoom, mapBus.dataVersion, settings.showParcels, settings.showPublicLand] as const,
    () => {
      clearTimeout(readTimer);
      if (!active.value || !mapBus.bounds) {
        fc.value = EMPTY;
        status.loading = false;
        status.count = 0;
        status.message = mapBus.bounds && wantsLand.value ? 'Zoom in to see land ownership' : null;
        return;
      }
      const seq = ++readSeq;
      const bounds = mapBus.bounds;
      const zoom = mapBus.zoom;
      readTimer = setTimeout(async () => {
        status.loading = true;
        const [rows, contacts] = await Promise.all([featuresInBbox(bounds, zoom < 12 ? 1500 : 5000), contactStatusMap()]);
        if (seq !== readSeq) return;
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
              owner: r.kind === 'public' ? r.unit_name || r.owner || '' : r.owner || 'Unknown owner',
              cls: r.cls ?? 'other',
              access: r.access ?? '',
              contact: contacts[r.key] ?? '',
              acres: r.acres ? Math.round(r.acres * 10) / 10 : 0,
            },
          });
        }
        // shading for public land, drawn once per spot however many records overlap there
        features.unshift(...publicShade(publicRecords));
        fc.value = { type: 'FeatureCollection', features };
        status.loading = false;
        status.count = features.length - features.filter((f) => f.properties?.kind === 'public-shade').length;
        status.message = settings.showParcels && zoom < 12 ? 'Zoom in to see property lines' : null;
      }, 150);
    },
    { immediate: true },
  );

  // 2) fetch missing data while browsing (online only; failures are silent)
  watch(
    () => [mapBus.bounds, mapBus.zoom, settings.autoCache, settings.enabledSources] as const,
    () => {
      clearTimeout(fetchTimer);
      const bounds = mapBus.bounds;
      if (!settings.autoCache || !bounds || mapBus.zoom < MIN_FETCH_ZOOM) return;
      if (tilesForBbox(bounds, DATA_TILE_Z).length > 16) return;
      fetchTimer = setTimeout(async () => {
        fetchCtrl?.abort();
        const ctrl = new AbortController();
        fetchCtrl = ctrl;
        try {
          const sources = sourcesForBbox(await allSources(), bounds, settings.enabledSources);
          let changed = false;
          await syncLandData(bounds, sources, {
            signal: ctrl.signal,
            concurrency: 2,
            onProgress: (p) => {
              if (p.total === 0) return;
              changed = true;
              status.fetching = p.done < p.total;
            },
          });
          if (changed && !ctrl.signal.aborted) mapBus.bumpData();
        } catch {
          // offline or service down — local data is still shown
        } finally {
          if (fetchCtrl === ctrl) status.fetching = false;
        }
      }, 700);
    },
    { deep: true },
  );

  onScopeDispose(() => {
    clearTimeout(readTimer);
    clearTimeout(fetchTimer);
    fetchCtrl?.abort();
  });

  return { fc, status };
}
