/**
 * Basemaps come from the USGS National Map (public domain), which allows
 * downloading tiles for offline use.
 *
 * The map asks for tiles through a custom `chtile://` protocol: a tile we've
 * downloaded is read from app storage (works with no signal), anything else
 * comes from the USGS server.
 */
import type { StyleSpecification } from 'maplibre-gl';
import { tilesForBbox, countTiles } from './geo';
import { deleteDir, deleteFile, download, exists, readBytes } from './platform/files';
import type { Bbox } from './sources';

export type BasemapId = 'topo' | 'imagery' | 'relief';

export type Basemap = {
  id: BasemapId;
  name: string;
  url: string;
  maxzoom: number;
  avgTileKb: number;
  attribution: string;
};

export const BASEMAPS: Basemap[] = [
  {
    id: 'topo',
    name: 'Topo',
    url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
    maxzoom: 16,
    avgTileKb: 18,
    attribution: 'USGS The National Map',
  },
  {
    id: 'imagery',
    name: 'Satellite',
    url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    maxzoom: 16,
    avgTileKb: 28,
    attribution: 'USGS The National Map: Orthoimagery (USDA NAIP)',
  },
  {
    id: 'relief',
    name: 'Shaded Relief',
    url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}',
    maxzoom: 16,
    avgTileKb: 12,
    attribution: 'USGS The National Map: 3D Elevation Program',
  },
];

/** Tiles are 256 px but MapLibre lays out 512 px per zoom level, so a map zoom of z draws tile level z + 1. */
const TILE_ZOOM_OFFSET = 1;

/** The highest map zoom at which this basemap still shows its own tiles at full sharpness (no upscaling). */
export function sharpZoom(id: string): number {
  const bm = BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
  return bm.maxzoom - TILE_ZOOM_OFFSET;
}

/**
 * How far past its sharpest zoom the map flies in to show a spot ("Show on map", a selected spot): one level, so the
 * tiles are drawn at most 2x enlarged. Every USGS basemap's tiles stop at level 16 (checked: level 17 and up answer
 * 404, imagery included), so going further only blurs the topo into a blank-looking sheet.
 */
export const FOCUS_OVERZOOM = 1;

/** The closest map zoom a "Show on map" or a selected spot flies to on this basemap. */
export function focusMaxZoom(id: string): number {
  return sharpZoom(id) + FOCUS_OVERZOOM;
}

/**
 * A fly-to zoom ("Show on map", a selected spot, a search result, a shared location) that zooms in no closer than
 * focusMaxZoom. It only stops zooming in: a map already closer than that (`current`) is never zoomed out by the cap.
 */
export const capFocusZoom = (zoom: number, id: string, current = -Infinity) => Math.min(zoom, Math.max(focusMaxZoom(id), current));

export const LABEL_FONT = ['OpenSansSemibold'];
export const MIN_OFFLINE_ZOOM = 6;

export const TILE_PROTOCOL = 'chtile';

const tilePath = (id: BasemapId, z: number, x: number, y: number) => `tiles/${id}/${z}/${x}/${y}.t`;

export const onlineTileUrl = (bm: Basemap, z: number, x: number, y: number) =>
  bm.url.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x));

/**
 * Tile loader for maplibre's addProtocol: `chtile://topo/14/4402/6526`.
 * Downloaded tile first, then the network.
 */
export async function loadTile(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const m = url.match(/^\w+:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)/);
  if (!m) throw new Error(`Bad tile URL ${url}`);
  const id = m[1] as BasemapId;
  const [z, x, y] = [Number(m[2]), Number(m[3]), Number(m[4])];
  const local = await readBytes(tilePath(id, z, x, y));
  if (local) return local;
  const bm = BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
  const res = await fetch(onlineTileUrl(bm, z, x, y), { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

export function buildStyle(id: BasemapId, origin = location.origin): StyleSpecification {
  const bm = BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
  return {
    version: 8,
    glyphs: `${origin}${import.meta.env.BASE_URL ?? '/'}glyphs/{fontstack}/{range}.pbf`,
    sources: {
      basemap: { type: 'raster', tiles: [`${TILE_PROTOCOL}://${bm.id}/{z}/{x}/{y}`], tileSize: 256, maxzoom: bm.maxzoom, attribution: bm.attribution },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e8e4d8' } },
      { id: 'basemap', type: 'raster', source: 'basemap' },
    ],
  };
}

export function estimateTiles(b: Bbox, maxZoom: number, basemaps: BasemapId[]) {
  const per = countTiles(b, MIN_OFFLINE_ZOOM, maxZoom);
  const kb = basemaps.reduce((s, id) => s + per * (BASEMAPS.find((m) => m.id === id)?.avgTileKb ?? 20), 0);
  return { tiles: per * basemaps.length, mb: kb / 1024 };
}

export type TileProgress = { done: number; total: number; bytes: number; failed: number };

export async function downloadTiles(
  b: Bbox,
  maxZoom: number,
  basemaps: BasemapId[],
  opts: { signal?: AbortSignal; onProgress?: (p: TileProgress) => void; concurrency?: number } = {},
): Promise<TileProgress> {
  const jobs: { id: BasemapId; z: number; x: number; y: number }[] = [];
  for (const id of basemaps) {
    const bm = BASEMAPS.find((m) => m.id === id);
    if (!bm) continue;
    for (let z = MIN_OFFLINE_ZOOM; z <= Math.min(maxZoom, bm.maxzoom); z++) {
      for (const t of tilesForBbox(b, z)) jobs.push({ id, z, x: t.x, y: t.y });
    }
  }
  const prog: TileProgress = { done: 0, total: jobs.length, bytes: 0, failed: 0 };
  let next = 0;
  let lastReport = 0;
  const report = (force = false) => {
    const now = Date.now();
    if (force || now - lastReport > 250) {
      lastReport = now;
      opts.onProgress?.({ ...prog });
    }
  };
  const worker = async () => {
    while (next < jobs.length) {
      if (opts.signal?.aborted) return;
      const j = jobs[next++];
      const path = tilePath(j.id, j.z, j.x, j.y);
      try {
        if (!(await exists(path))) {
          const bm = BASEMAPS.find((m) => m.id === j.id)!;
          // await first: `prog.bytes += await …` would read the total before other workers add to it
          const size = await download(onlineTileUrl(bm, j.z, j.x, j.y), path);
          prog.bytes += size;
        }
      } catch {
        if (opts.signal?.aborted) return;
        prog.failed++;
      }
      prog.done++;
      report();
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 6 }, worker));
  report(true);
  if (opts.signal?.aborted) throw new Error('Cancelled');
  return prog;
}

/** Delete tiles inside `b` that aren't needed by any region in `keep`. */
export async function deleteTiles(b: Bbox, maxZoom: number, basemaps: BasemapId[], keep: { bbox: Bbox; maxZoom: number; basemaps: BasemapId[] }[]) {
  for (const id of basemaps) {
    for (let z = MIN_OFFLINE_ZOOM; z <= maxZoom; z++) {
      const keepSet = new Set<string>();
      for (const k of keep) {
        if (!k.basemaps.includes(id) || k.maxZoom < z) continue;
        for (const t of tilesForBbox(k.bbox, z)) keepSet.add(`${t.x}/${t.y}`);
      }
      for (const t of tilesForBbox(b, z)) {
        if (keepSet.has(`${t.x}/${t.y}`)) continue;
        await deleteFile(tilePath(id, z, t.x, t.y));
      }
    }
  }
}

export async function deleteAllTiles() {
  await deleteDir('tiles');
}
