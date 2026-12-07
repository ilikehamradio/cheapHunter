/**
 * Terrain: ground elevation from USGS 3DEP (free, public), stored on the phone as small
 * raw elevation grids so it works with no signal.
 *
 * A grid is one `exportImage` call: little-endian float32 meters, row by row from the
 * north-west corner, followed by a 1-bit validity mask we don't need. Grids are fetched
 * for each offline area and, when there's signal, for the stretch you're navigating.
 */
import { kvGet, kvSet } from './db';
import { distanceM } from './geo';
import { deleteFile, download, readBytes } from './platform/files';
import type { Bbox } from './sources';

const SERVICE = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
/** ~1 arc-second (≈30 m), 3DEP's nationwide resolution. */
const DEG_PER_PX = 1 / 3600;
const MAX_PX = 1024;
const INDEX_KEY = 'elevGrids';
/** Navigation grids kept around (offline-area grids are kept until the area is deleted). */
const MAX_NAV_GRIDS = 12;

export type GridMeta = { id: string; bbox: Bbox; w: number; h: number; created: number };
export type Grid = GridMeta & { data: Float32Array };

export function gridUrl(b: Bbox, w: number, h: number) {
  return (
    `${SERVICE}?bbox=${b.join(',')}&bboxSR=4326&imageSR=4326&size=${w},${h}` +
    '&format=bip&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image'
  );
}

export function gridSize(b: Bbox): { w: number; h: number } {
  const clamp = (n: number) => Math.max(2, Math.min(MAX_PX, Math.ceil(n - 1e-6)));
  return { w: clamp((b[2] - b[0]) / DEG_PER_PX), h: clamp((b[3] - b[1]) / DEG_PER_PX) };
}

/** Decode the raw grid bytes (extra trailing mask bytes are ignored). NoData becomes NaN. */
export function decodeGrid(buf: ArrayBuffer, w: number, h: number): Float32Array {
  if (buf.byteLength < w * h * 4) throw new Error('Elevation grid is incomplete');
  const view = new DataView(buf);
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const v = view.getFloat32(i * 4, true);
    out[i] = v > -500 && v < 9000 ? v : NaN;
  }
  return out;
}

const path = (id: string) => `elev/${id}.f32`;
let index: GridMeta[] | null = null;
const loaded = new Map<string, Grid>();

async function getIndex(): Promise<GridMeta[]> {
  if (!index) index = (await kvGet<GridMeta[]>(INDEX_KEY))?.value ?? [];
  return index;
}
async function saveIndex(list: GridMeta[]) {
  index = list;
  await kvSet(INDEX_KEY, list);
}

/** For tests. */
export function resetElevationCache() {
  index = null;
  loaded.clear();
}

/** Download and store an elevation grid covering `b` (replaces an existing grid with the same id). */
export async function fetchGrid(id: string, b: Bbox): Promise<GridMeta> {
  const { w, h } = gridSize(b);
  await download(gridUrl(b, w, h), path(id));
  const buf = await readBytes(path(id));
  if (!buf) throw new Error('Elevation download failed');
  const data = decodeGrid(buf, w, h);
  const meta: GridMeta = { id, bbox: b, w, h, created: Date.now() };
  loaded.set(id, { ...meta, data });
  let list = (await getIndex()).filter((g) => g.id !== id);
  list.push(meta);
  // keep only the newest navigation grids
  const nav = list.filter((g) => g.id.startsWith('nav-')).sort((a, z) => z.created - a.created);
  for (const old of nav.slice(MAX_NAV_GRIDS)) {
    await deleteFile(path(old.id)).catch(() => {});
    loaded.delete(old.id);
    list = list.filter((g) => g.id !== old.id);
  }
  await saveIndex(list);
  return meta;
}

export async function deleteGrid(id: string) {
  loaded.delete(id);
  await deleteFile(path(id)).catch(() => {});
  await saveIndex((await getIndex()).filter((g) => g.id !== id));
}

const covers = (b: Bbox, p: [number, number]) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];

/** Is there a stored grid containing every one of these points? */
export async function hasCoverage(...pts: [number, number][]) {
  return (await getIndex()).some((g) => pts.every((p) => covers(g.bbox, p)));
}

async function load(meta: GridMeta): Promise<Grid | null> {
  const hit = loaded.get(meta.id);
  if (hit) return hit;
  const buf = await readBytes(path(meta.id));
  if (!buf) return null;
  const grid = { ...meta, data: decodeGrid(buf, meta.w, meta.h) };
  loaded.set(meta.id, grid);
  return grid;
}

/** Bilinear elevation (m) from one grid, or null outside it / over NoData. */
export function sampleGrid(g: Grid, lon: number, lat: number): number | null {
  if (!covers(g.bbox, [lon, lat])) return null;
  // pixel centers sit half a pixel in from the bbox edges; rows run north to south
  const fx = ((lon - g.bbox[0]) / (g.bbox[2] - g.bbox[0])) * g.w - 0.5;
  const fy = ((g.bbox[3] - lat) / (g.bbox[3] - g.bbox[1])) * g.h - 0.5;
  const x0 = Math.max(0, Math.min(g.w - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(g.h - 1, Math.floor(fy)));
  const x1 = Math.min(g.w - 1, x0 + 1);
  const y1 = Math.min(g.h - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const at = (x: number, y: number) => g.data[y * g.w + x];
  const v =
    at(x0, y0) * (1 - tx) * (1 - ty) + at(x1, y0) * tx * (1 - ty) + at(x0, y1) * (1 - tx) * ty + at(x1, y1) * tx * ty;
  return Number.isFinite(v) ? v : null;
}

/** Finest stored grids first, so detailed nav/area grids win over coarse ones. */
async function gridsFor(pts: [number, number][]): Promise<Grid[]> {
  const metas = (await getIndex())
    .filter((g) => pts.some((p) => covers(g.bbox, p)))
    .sort((a, z) => (a.bbox[2] - a.bbox[0]) / a.w - (z.bbox[2] - z.bbox[0]) / z.w);
  const out: Grid[] = [];
  for (const m of metas) {
    const g = await load(m);
    if (g) out.push(g);
  }
  return out;
}

export type Profile = {
  /** Distance from the start of each sample, meters. */
  dist: number[];
  /** Elevation of each sample, meters (null where there's no data). */
  elev: (number | null)[];
};

/** Elevation along the straight line a → b, about every 30 m (at most 200 samples). */
export async function lineProfile(a: [number, number], b: [number, number]): Promise<Profile> {
  const total = distanceM(a, b);
  const n = Math.max(2, Math.min(200, Math.ceil(total / 30) + 1));
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  const grids = await gridsFor([a, b]);
  return {
    dist: pts.map((_, i) => (total * i) / (n - 1)),
    elev: pts.map((p) => {
      for (const g of grids) {
        const v = sampleGrid(g, p[0], p[1]);
        if (v !== null) return v;
      }
      return null;
    }),
  };
}

export type TerrainStats = {
  startElev: number;
  endElev: number;
  /** Total meters up / down along the way. */
  climb: number;
  descent: number;
  /** Steepest stretch (rise over run, e.g. 0.2 = 20 %), measured over ~90 m so DEM noise doesn't spike it. */
  maxGrade: number;
};

/** Summary of a profile, or null when it has too little elevation data to mean anything. */
export function terrainStats(p: Profile): TerrainStats | null {
  const pts = p.dist.map((d, i) => [d, p.elev[i]] as const).filter((x): x is readonly [number, number] => x[1] !== null);
  if (pts.length < 2 || pts.length < p.elev.length * 0.8) return null;
  let climb = 0;
  let descent = 0;
  for (let i = 1; i < pts.length; i++) {
    const dh = pts[i][1] - pts[i - 1][1];
    if (dh > 0) climb += dh;
    else descent -= dh;
  }
  let maxGrade = 0;
  for (let i = 0; i < pts.length; i++) {
    // compare with the sample ~90 m further on
    let j = i + 1;
    while (j < pts.length && pts[j][0] - pts[i][0] < 90) j++;
    if (j >= pts.length) j = pts.length - 1;
    const run = pts[j][0] - pts[i][0];
    if (run >= 30) maxGrade = Math.max(maxGrade, Math.abs(pts[j][1] - pts[i][1]) / run);
  }
  return { startElev: pts[0][1], endElev: pts[pts.length - 1][1], climb, descent, maxGrade };
}

/**
 * Travel-time multiplier for a slope (rise/run) relative to flat ground.
 * Walking: Tobler's hiking function (fastest on a slight downhill, slower up and down steep ground).
 * UTV: a gentler version. Truck: roads, so flat.
 */
export function slopeSpeedFactor(slope: number, mode: 'walk' | 'utv' | 'truck'): number {
  if (mode === 'truck') return 1;
  const tobler = Math.exp(-3.5 * (Math.abs(slope + 0.05) - 0.05));
  return mode === 'walk' ? tobler : Math.min(1, Math.sqrt(tobler));
}

/** Seconds to cover the profile at `flatSpeedMps`, slowed by the terrain. */
export function terrainTimeS(p: Profile, flatSpeedMps: number, mode: 'walk' | 'utv' | 'truck'): number {
  let s = 0;
  for (let i = 1; i < p.dist.length; i++) {
    const run = p.dist[i] - p.dist[i - 1];
    const a = p.elev[i - 1];
    const b = p.elev[i];
    const slope = a !== null && b !== null && run > 0 ? (b - a) / run : 0;
    s += run / (flatSpeedMps * slopeSpeedFactor(slope, mode));
  }
  return s;
}

/** Make sure terrain between two points is on the phone; fetches a grid when there's signal. */
export async function ensureNavGrid(a: [number, number], b: [number, number]): Promise<boolean> {
  if (await hasCoverage(a, b)) return true;
  const pad = 0.004; // ~400 m
  const bbox: Bbox = [Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad];
  const key = bbox.map((v) => v.toFixed(3)).join('_');
  try {
    await fetchGrid(`nav-${key}`, bbox);
    return true;
  } catch {
    return false;
  }
}

export function formatElev(m: number, units: 'imperial' | 'metric') {
  return units === 'metric' ? `${Math.round(m)} m` : `${Math.round(m * 3.28084).toLocaleString()} ft`;
}
