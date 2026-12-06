/**
 * Basemaps come from the USGS National Map (public domain), which allows
 * downloading tiles for offline use.
 *
 * Each basemap is drawn twice: an online raster source, and on top of it a
 * file:// raster source pointing at tiles we downloaded. Inside a downloaded
 * area the local tiles cover the online ones (and work with no signal);
 * outside it the local source has no files and the online layer shows through.
 */
import { Directory, File, Paths } from 'expo-file-system';
import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import { OPEN_SANS_SEMIBOLD_0_255 } from './glyphData';
import { tilesForBbox, countTiles } from './geo';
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

export const LABEL_FONT = ['OpenSansSemibold'];
export const MIN_OFFLINE_ZOOM = 6;

const root = () => Paths.document.uri.replace(/\/?$/, '/');
const tileDirUri = (id: BasemapId) => `${root()}tiles/${id}`;
const tilePath = (id: BasemapId, z: number, x: number, y: number) => `${tileDirUri(id)}/${z}/${x}/${y}.t`;

/** Write the bundled label font to disk so MapLibre can load it via file://. */
export function ensureGlyphs() {
  const f = new File(`${root()}glyphs/${LABEL_FONT[0]}/0-255.pbf`);
  if (f.exists) return;
  new Directory(`${root()}glyphs/${LABEL_FONT[0]}`).create({ intermediates: true, idempotent: true });
  const bin = atob(OPEN_SANS_SEMIBOLD_0_255);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  f.create({ intermediates: true, overwrite: true });
  f.write(bytes);
}

export function buildStyle(id: BasemapId): StyleSpecification {
  const bm = BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
  return {
    version: 8,
    glyphs: `${root()}glyphs/{fontstack}/{range}.pbf`,
    sources: {
      'basemap-online': { type: 'raster', tiles: [bm.url], tileSize: 256, maxzoom: bm.maxzoom, attribution: bm.attribution },
      'basemap-offline': { type: 'raster', tiles: [`${tileDirUri(bm.id)}/{z}/{x}/{y}.t`], tileSize: 256, maxzoom: bm.maxzoom },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e8e4d8' } },
      { id: 'basemap-online', type: 'raster', source: 'basemap-online' },
      { id: 'basemap-offline', type: 'raster', source: 'basemap-offline' },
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
  const madeDirs = new Set<string>();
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
      const file = new File(tilePath(j.id, j.z, j.x, j.y));
      try {
        if (!file.exists) {
          const dir = `${tileDirUri(j.id)}/${j.z}/${j.x}`;
          if (!madeDirs.has(dir)) {
            new Directory(dir).create({ intermediates: true, idempotent: true });
            madeDirs.add(dir);
          }
          const url = BASEMAPS.find((m) => m.id === j.id)!.url
            .replace('{z}', String(j.z)).replace('{y}', String(j.y)).replace('{x}', String(j.x));
          const out = await File.downloadFileAsync(url, file, { idempotent: true, signal: opts.signal });
          prog.bytes += out.size ?? 0;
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
export function deleteTiles(b: Bbox, maxZoom: number, basemaps: BasemapId[], keep: { bbox: Bbox; maxZoom: number; basemaps: BasemapId[] }[]) {
  for (const id of basemaps) {
    for (let z = MIN_OFFLINE_ZOOM; z <= maxZoom; z++) {
      const keepSet = new Set<string>();
      for (const k of keep) {
        if (!k.basemaps.includes(id) || k.maxZoom < z) continue;
        for (const t of tilesForBbox(k.bbox, z)) keepSet.add(`${t.x}/${t.y}`);
      }
      for (const t of tilesForBbox(b, z)) {
        if (keepSet.has(`${t.x}/${t.y}`)) continue;
        const f = new File(tilePath(id, z, t.x, t.y));
        try {
          if (f.exists) f.delete();
        } catch {}
      }
    }
  }
}

export function deleteAllTiles() {
  const d = new Directory(`${root()}tiles`);
  if (d.exists) d.delete();
}
