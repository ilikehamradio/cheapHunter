/**
 * Reads parcels/public land for the current viewport from SQLite and, when
 * online with auto-cache on, fills in missing areas from the government
 * services (which then stay available offline).
 */
import { useEffect, useRef, useState } from 'react';
import { featuresInBbox, type FeatureRow } from '../lib/db';
import { allSources, sourcesForBbox, syncLandData } from '../lib/landData';
import { useMapBus } from '../lib/mapBus';
import { contactStatusMap } from '../lib/markups';
import { useSettings } from '../lib/settings';
import { DATA_TILE_Z, tilesForBbox } from '../lib/geo';

const MIN_DATA_ZOOM = 10;
const MIN_FETCH_ZOOM = 13;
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
  const bounds = useMapBus((s) => s.bounds);
  const zoom = useMapBus((s) => s.zoom);
  const dataVersion = useMapBus((s) => s.dataVersion);
  const bumpData = useMapBus((s) => s.bumpData);
  const { autoCache, enabledSources, showParcels, showPublicLand } = useSettings();
  const [fc, setFc] = useState<GeoJSON.FeatureCollection>(EMPTY);
  const [status, setStatus] = useState<LandStatus>({ loading: false, fetching: false, message: null, count: 0 });
  const fetchCtrl = useRef<AbortController | null>(null);
  const readSeq = useRef(0);

  // 1) read from SQLite
  const active = !!bounds && (showParcels || showPublicLand) && zoom >= MIN_DATA_ZOOM;
  useEffect(() => {
    if (!active || !bounds) return;
    const seq = ++readSeq.current;
    const t = setTimeout(async () => {
      setStatus((s) => ({ ...s, loading: true }));
      const [rows, contacts] = await Promise.all([featuresInBbox(bounds, zoom < 12 ? 1500 : 5000), contactStatusMap()]);
      if (seq !== readSeq.current) return;
      const features: GeoJSON.Feature[] = [];
      for (const r of rows) {
        if (r.kind === 'parcel' && (!showParcels || zoom < 12)) continue;
        if (r.kind === 'public' && !showPublicLand) continue;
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
      setFc({ type: 'FeatureCollection', features });
      setStatus((s) => ({
        ...s,
        loading: false,
        count: features.length,
        message: showParcels && zoom < 12 ? 'Zoom in to see property lines' : null,
      }));
    }, 150);
    return () => clearTimeout(t);
  }, [active, bounds, zoom, dataVersion, showParcels, showPublicLand]);

  // 2) fetch missing data while browsing (online only; failures are silent)
  useEffect(() => {
    if (!autoCache || !bounds || zoom < MIN_FETCH_ZOOM) return;
    if (tilesForBbox(bounds, DATA_TILE_Z).length > 16) return;
    const t = setTimeout(async () => {
      fetchCtrl.current?.abort();
      const ctrl = new AbortController();
      fetchCtrl.current = ctrl;
      try {
        const sources = sourcesForBbox(await allSources(), bounds, enabledSources);
        let changed = false;
        await syncLandData(bounds, sources, {
          signal: ctrl.signal,
          concurrency: 2,
          onProgress: (p) => {
            if (p.total === 0) return;
            changed = true;
            setStatus((s) => ({ ...s, fetching: p.done < p.total }));
          },
        });
        if (changed && !ctrl.signal.aborted) bumpData();
      } catch {
        // offline or service down — local data is still shown
      } finally {
        if (fetchCtrl.current === ctrl) setStatus((s) => ({ ...s, fetching: false }));
      }
    }, 700);
    return () => clearTimeout(t);
  }, [bounds, zoom, autoCache, enabledSources, bumpData]);

  if (!active) {
    return {
      fc: EMPTY,
      status: { ...status, loading: false, count: 0, message: bounds && (showParcels || showPublicLand) ? 'Zoom in to see land ownership' : null },
    };
  }
  return { fc, status };
}
