/**
 * Offline regions: a named bbox for which we download basemap tiles plus all
 * parcel and public-land polygons, so the area works with zero signal.
 */
import { create } from 'zustand';
import { getDb, uid } from './db';
import { downloadTiles, deleteTiles, type BasemapId } from './basemaps';
import { allSources, pruneLandData, sourcesForBbox, syncLandData } from './landData';
import type { Bbox } from './sources';

export type Region = {
  id: string;
  name: string;
  bbox: Bbox;
  maxZoom: number;
  basemaps: BasemapId[];
  status: 'queued' | 'downloading' | 'complete' | 'error' | 'cancelled';
  progress: number;
  tileCount: number;
  featureCount: number;
  bytes: number;
  error?: string | null;
  created: number;
};

type Row = {
  id: string; name: string; minx: number; miny: number; maxx: number; maxy: number; max_zoom: number;
  basemaps: string; status: Region['status']; progress: number; tile_count: number; feature_count: number;
  bytes: number; error: string | null; created: number;
};

const fromRow = (r: Row): Region => ({
  id: r.id,
  name: r.name,
  bbox: [r.minx, r.miny, r.maxx, r.maxy],
  maxZoom: r.max_zoom,
  basemaps: JSON.parse(r.basemaps),
  status: r.status,
  progress: r.progress,
  tileCount: r.tile_count,
  featureCount: r.feature_count,
  bytes: r.bytes,
  error: r.error,
  created: r.created,
});

export async function listRegions(): Promise<Region[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>('SELECT * FROM regions ORDER BY created DESC');
  return rows.map(fromRow);
}

async function updateRegion(id: string, patch: Partial<Record<keyof Row, any>>) {
  const db = await getDb();
  const keys = Object.keys(patch);
  if (!keys.length) return;
  await db.runAsync(
    `UPDATE regions SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    ...keys.map((k) => (patch as any)[k]),
    id,
  );
}

type Live = { phase: string; progress: number; detail: string };

type DownloadState = {
  regions: Region[];
  live: Record<string, Live>;
  refresh: () => Promise<void>;
  start: (r: { name: string; bbox: Bbox; maxZoom: number; basemaps: BasemapId[]; enabledSources: Record<string, boolean> }) => Promise<string>;
  resume: (id: string, enabledSources: Record<string, boolean>, force?: boolean) => Promise<void>;
  cancel: (id: string) => void;
  remove: (id: string) => Promise<void>;
};

const controllers = new Map<string, AbortController>();

async function run(region: Region, enabledSources: Record<string, boolean>, force: boolean, set: (fn: (s: DownloadState) => Partial<DownloadState>) => void, refresh: () => Promise<void>) {
  const ctrl = new AbortController();
  controllers.set(region.id, ctrl);
  const setLive = (l: Live | null) =>
    set((s) => {
      const live = { ...s.live };
      if (l) live[region.id] = l;
      else delete live[region.id];
      return { live };
    });
  try {
    await updateRegion(region.id, { status: 'downloading', error: null });
    await refresh();

    // 1) parcels + public land (small, most valuable — do first)
    const sources = sourcesForBbox(await allSources(), region.bbox, enabledSources);
    let features = 0;
    await syncLandData(region.bbox, sources, {
      signal: ctrl.signal,
      force,
      onProgress: (p) => {
        features = p.features;
        setLive({
          phase: 'Land ownership data',
          progress: p.total ? (p.done / p.total) * 0.35 : 0.35,
          detail: `${p.done}/${p.total} areas · ${p.features.toLocaleString()} parcels`,
        });
      },
    });
    const db = await getDb();
    const cnt = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) n FROM features WHERE minx <= ? AND maxx >= ? AND miny <= ? AND maxy >= ?',
      region.bbox[2], region.bbox[0], region.bbox[3], region.bbox[1],
    );
    features = cnt?.n ?? features;
    await updateRegion(region.id, { feature_count: features, progress: 0.35 });

    // 2) basemap tiles
    const tp = await downloadTiles(region.bbox, region.maxZoom, region.basemaps, {
      signal: ctrl.signal,
      onProgress: (p) =>
        setLive({
          phase: 'Map tiles',
          progress: 0.35 + (p.total ? (p.done / p.total) * 0.65 : 0.65),
          detail: `${p.done.toLocaleString()}/${p.total.toLocaleString()} tiles · ${(p.bytes / 1048576).toFixed(1)} MB${p.failed ? ` · ${p.failed} unavailable` : ''}`,
        }),
    });
    await updateRegion(region.id, { status: 'complete', progress: 1, tile_count: tp.done - tp.failed, bytes: tp.bytes });
  } catch (e: any) {
    const cancelled = ctrl.signal.aborted;
    await updateRegion(region.id, { status: cancelled ? 'cancelled' : 'error', error: cancelled ? null : String(e?.message ?? e) });
  } finally {
    controllers.delete(region.id);
    setLive(null);
    await refresh();
  }
}

export const useDownloads = create<DownloadState>((set, get) => ({
  regions: [],
  live: {},
  refresh: async () => set({ regions: await listRegions() }),
  start: async ({ name, bbox, maxZoom, basemaps, enabledSources }) => {
    const db = await getDb();
    const id = uid();
    await db.runAsync(
      `INSERT INTO regions (id, name, minx, miny, maxx, maxy, max_zoom, basemaps, status, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      id, name, bbox[0], bbox[1], bbox[2], bbox[3], maxZoom, JSON.stringify(basemaps), Date.now(),
    );
    await get().refresh();
    const region = get().regions.find((r) => r.id === id)!;
    run(region, enabledSources, false, set, get().refresh);
    return id;
  },
  resume: async (id, enabledSources, force = false) => {
    const region = get().regions.find((r) => r.id === id);
    if (!region || controllers.has(id)) return;
    run(region, enabledSources, force, set, get().refresh);
  },
  cancel: (id) => controllers.get(id)?.abort(),
  remove: async (id) => {
    controllers.get(id)?.abort();
    const all = await listRegions();
    const region = all.find((r) => r.id === id);
    if (!region) return;
    const others = all.filter((r) => r.id !== id);
    deleteTiles(region.bbox, region.maxZoom, region.basemaps, others.map((o) => ({ bbox: o.bbox, maxZoom: o.maxZoom, basemaps: o.basemaps })));
    await pruneLandData(region.bbox, others.map((o) => o.bbox));
    const db = await getDb();
    await db.runAsync('DELETE FROM regions WHERE id = ?', id);
    await get().refresh();
  },
}));
