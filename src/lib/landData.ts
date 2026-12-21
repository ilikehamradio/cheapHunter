/**
 * Pulls parcel + public-land polygons from public ArcGIS REST services and
 * stores them in SQLite so they can be viewed and tapped offline. Private parcels are
 * property lines only: no owner, address, value or legal description is requested or kept.
 *
 * Data is fetched on a fixed z13 tile grid (~5 km squares). A tile is fetched
 * once per source and remembered in `data_tiles`, so overlapping downloads and
 * casual browsing never re-download the same area.
 */
import { getDb, listCustomSources } from './db';
import { getJson } from './platform/http';
import type { SqlValue } from './platform/sql';
import { DATA_TILE_Z, bboxOfGeometry, geometryAcres, tileToBbox, tilesForBbox } from './geo';
import { publicLandClass, MANAGER_NAMES } from './publicLand';
import { inNewJersey } from './newJersey';
import { BUILTIN_SOURCES, USER_AGENT, bboxIntersects, outFieldsFor, recordLinkAttrs, type Bbox, type DataSource } from './sources';

const PAGE_SIZE = 1000;
const MAX_PAGES_PER_TILE = 40;

export async function allSources(): Promise<DataSource[]> {
  return [...BUILTIN_SOURCES, ...(await listCustomSources())];
}

export function sourcesForBbox(sources: DataSource[], b: Bbox, enabled: Record<string, boolean>) {
  return sources.filter((s) => enabled[s.id] !== false && bboxIntersects(s.bbox, b));
}

async function fetchJson(url: string, signal?: AbortSignal, timeoutMs = 45000): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) throw new Error('Cancelled');
    try {
      const json = await getJson(url, { signal, timeoutMs, headers: { 'User-Agent': USER_AGENT } });
      if (json?.error) throw new Error(json.error.message ?? 'Service error');
      return json;
    } catch (e) {
      lastErr = e;
      if (signal?.aborted) throw new Error('Cancelled');
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function qs(params: Record<string, string | number | boolean>) {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

/** Every feature of a source intersecting a bbox, whichever protocol the service supports. */
export async function queryBbox(src: DataSource, b: Bbox, signal?: AbortSignal): Promise<GeoJSON.Feature[]> {
  return src.protocol === 'identify' ? identifyBbox(src, b, signal) : queryFeatureLayer(src, b, signal);
}

// ---------- identify fallback (for MapServers with query disabled) ----------

const IDENTIFY_LIMIT = 2000;

function ringIsClockwise(r: number[][]) {
  let sum = 0;
  for (let i = 0; i < r.length - 1; i++) sum += (r[i + 1][0] - r[i][0]) * (r[i + 1][1] + r[i][1]);
  return sum > 0;
}

function pointInRing(p: number[], r: number[][]) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
  }
  return inside;
}

/** Esri JSON rings -> GeoJSON Polygon/MultiPolygon (outer rings are clockwise in Esri JSON). */
export function esriRingsToGeoJSON(rings: number[][][]): GeoJSON.Polygon | GeoJSON.MultiPolygon | null {
  const polys: number[][][][] = [];
  const holes: number[][][] = [];
  for (const r of rings) {
    if (r.length < 4) continue;
    if (ringIsClockwise(r)) polys.push([r]);
    else holes.push(r);
  }
  if (!polys.length) {
    // no clockwise rings: treat every ring as an outer ring
    holes.forEach((h) => polys.push([h]));
    holes.length = 0;
  }
  for (const h of holes) {
    const owner = polys.find((p) => pointInRing(h[0], p[0])) ?? polys[0];
    owner.push(h);
  }
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

async function identifyBbox(src: DataSource, b: Bbox, signal?: AbortSignal, depth = 0): Promise<GeoJSON.Feature[]> {
  const m = src.url.match(/^(.*\/MapServer)\/(\d+)$/);
  if (!m) throw new Error('identify requires a MapServer layer URL');
  const env = b.map((v) => v.toFixed(6)).join(',');
  const url =
    `${m[1]}/identify?` +
    qs({
      geometry: env,
      geometryType: 'esriGeometryEnvelope',
      sr: 4326,
      layers: `all:${m[2]}`,
      tolerance: 0,
      mapExtent: env,
      imageDisplay: '1024,1024,96',
      returnGeometry: true,
      maxAllowableOffset: src.maxOffset ?? 0.000005,
      geometryPrecision: 6,
      f: 'json',
    });
  const json = await fetchJson(url, signal, 90000);
  const results: any[] = json.results ?? [];
  if ((results.length >= IDENTIFY_LIMIT || json.exceededTransferLimit) && depth < 4) {
    const mx = (b[0] + b[2]) / 2;
    const my = (b[1] + b[3]) / 2;
    const quads: Bbox[] = [[b[0], b[1], mx, my], [mx, b[1], b[2], my], [b[0], my, mx, b[3]], [mx, my, b[2], b[3]]];
    const seen = new Set<string | number>();
    const out: GeoJSON.Feature[] = [];
    for (const q of quads) {
      for (const f of await identifyBbox(src, q, signal, depth + 1)) {
        if (f.id !== undefined && seen.has(f.id)) continue;
        if (f.id !== undefined) seen.add(f.id);
        out.push(f);
      }
    }
    return out;
  }
  // identify can't be limited to some fields: the service sends whole records, owner fields
  // included. They exist only in memory here; normalize() keeps the allowed fields (parcel ID,
  // county, acres, record link) and the raw attributes are discarded, never stored.
  const out: GeoJSON.Feature[] = [];
  for (const r of results) {
    const geom = r.geometry?.rings ? esriRingsToGeoJSON(r.geometry.rings) : null;
    if (!geom) continue;
    const a = r.attributes ?? {};
    out.push({ type: 'Feature', id: a.objectid ?? a.OBJECTID, properties: a, geometry: geom });
  }
  return out;
}

/** Query every feature of a FeatureServer/MapServer layer intersecting a bbox (handles pagination). */
async function queryFeatureLayer(src: DataSource, b: Bbox, signal?: AbortSignal): Promise<GeoJSON.Feature[]> {
  const out: GeoJSON.Feature[] = [];
  // never '*': a layer's every attribute may include owner names and addresses
  const outFields = outFieldsFor(src).join(',') || (src.idField ?? 'OBJECTID');
  for (let page = 0; page < MAX_PAGES_PER_TILE; page++) {
    const url =
      `${src.url}/query?` +
      qs({
        where: '1=1',
        geometry: b.map((v) => v.toFixed(6)).join(','),
        geometryType: 'esriGeometryEnvelope',
        inSR: 4326,
        spatialRel: 'esriSpatialRelIntersects',
        outFields,
        returnGeometry: true,
        outSR: 4326,
        geometryPrecision: 6,
        maxAllowableOffset: src.maxOffset ?? 0.000005,
        resultOffset: page * PAGE_SIZE,
        resultRecordCount: PAGE_SIZE,
        f: 'geojson',
      });
    const json = await fetchJson(url, signal);
    const feats: GeoJSON.Feature[] = json.features ?? [];
    out.push(...feats);
    const exceeded = json.exceededTransferLimit || json.properties?.exceededTransferLimit;
    if (!exceeded && feats.length < PAGE_SIZE) break;
    if (feats.length === 0) break;
  }
  return out;
}

export async function fetchLayerInfo(url: string, signal?: AbortSignal) {
  return fetchJson(`${url}?f=json`, signal, 20000);
}

// ---------- normalization ----------

const clean = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return s.toLowerCase() === 'null' ? '' : s;
};

function pick(props: Record<string, any>, names?: string[]) {
  if (!names) return '';
  for (const n of names) {
    const v = clean(props[n]);
    if (v) return v;
  }
  return '';
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export type NormalizedFeature = {
  key: string;
  kind: 'parcel' | 'public';
  /** Public land: the managing agency (always empty for private parcels). */
  owner: string;
  /** Public land: the owning agency (always empty for private parcels). */
  owner2: string;
  /** Always empty (kept for the storage shape). */
  mail: string;
  /** Always empty (kept for the storage shape). */
  site: string;
  acres: number | null;
  parcelNo: string;
  county: string;
  /** Always null (kept for the storage shape). */
  value: number | null;
  /** Public land: the designation (always empty for private parcels). */
  legal: string;
  cls: string;
  access: string;
  unitName: string;
  attrs: Record<string, any>;
  geom: GeoJSON.Geometry;
  bbox: Bbox;
};

/**
 * One layer record in the app's shape. Private parcels keep only the shape, acres, parcel ID, county
 * and record link (New Jersey: shape and acres). Owner names, addresses, values and legal
 * descriptions are never read, whatever the layer sends.
 */
export function normalize(src: DataSource, f: GeoJSON.Feature): NormalizedFeature | null {
  if (!f.geometry || (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon')) return null;
  const p = (f.properties ?? {}) as Record<string, any>;
  const fm = src.fields;
  const bbox = bboxOfGeometry(f.geometry);
  const idField = src.idField ?? 'OBJECTID';
  const oid = f.id ?? p[idField] ?? p.OBJECTID ?? p.objectid ?? p.FID;
  let acres = fm.acres ? num(p[fm.acres]) : null;
  if (acres === null && fm.sqft) {
    const sq = num(p[fm.sqft]);
    if (sq) acres = sq / 43560;
  }
  if (acres === null || acres <= 0) acres = geometryAcres(f.geometry);

  if (src.kind === 'public') {
    const parcelNo = fm.parcelId ? clean(p[fm.parcelId]) : '';
    const id = oid ?? (parcelNo || bbox.map((v) => v.toFixed(5)).join('_'));
    const mgr = fm.manager ? clean(p[fm.manager]) : '';
    const mtype = fm.managerType ? clean(p[fm.managerType]) : '';
    return {
      key: `${src.id}:${id}`,
      kind: 'public',
      owner: src.publicManager || MANAGER_NAMES[mgr] || mgr || pick(p, fm.owner),
      owner2: MANAGER_NAMES[pick(p, fm.owner)] || pick(p, fm.owner),
      mail: '',
      site: '',
      acres,
      parcelNo: '',
      county: fm.county ? clean(p[fm.county]) : '',
      value: null,
      legal: fm.designation ? clean(p[fm.designation]) : '',
      cls: src.publicClass ?? publicLandClass(mgr, mtype),
      access: fm.access ? clean(p[fm.access]) : src.publicAccess ?? '',
      unitName: fm.unitName ? clean(p[fm.unitName]) : '',
      attrs: p,
      geom: f.geometry,
      bbox,
    };
  }
  const empty = { owner: '', owner2: '', mail: '', site: '', value: null, legal: '', cls: 'private', access: '', unitName: '' };
  if (src.withheld || inNewJersey((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2)) {
    // New Jersey (Daniel's Law): nothing from the record but its shape
    const id = oid ?? bbox.map((v) => v.toFixed(5)).join('_');
    return { key: `${src.id}:${id}`, kind: 'parcel', ...empty, acres: geometryAcres(f.geometry), parcelNo: '', county: '', attrs: {}, geom: f.geometry, bbox };
  }
  const parcelNo = fm.parcelId ? clean(p[fm.parcelId]) : '';
  const id = oid ?? (parcelNo || bbox.map((v) => v.toFixed(5)).join('_'));
  return {
    key: `${src.id}:${id}`,
    kind: 'parcel',
    ...empty,
    acres,
    parcelNo,
    county: fm.county ? clean(p[fm.county]) : '',
    attrs: recordLinkAttrs(src, p),
    geom: f.geometry,
    bbox,
  };
}

// ---------- storage ----------

const INSERT_FEATURE = `INSERT OR REPLACE INTO features
  (key, kind, source_id, owner, owner2, mail, site, acres, parcel_no, county, value, legal, cls, access, unit_name, attrs, geom, minx, miny, maxx, maxy, updated)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

async function storeTile(src: DataSource, x: number, y: number, feats: NormalizedFeature[]) {
  const db = await getDb();
  const now = Date.now();
  const stmts: [string, SqlValue[]][] = [];
  for (const f of feats) {
    stmts.push([
      INSERT_FEATURE,
      [
        f.key, f.kind, src.id, f.owner || null, f.owner2 || null, f.mail || null, f.site || null,
        f.acres, f.parcelNo || null, f.county || null, f.value, f.legal || null, f.cls, f.access || null,
        f.unitName || null, JSON.stringify(f.attrs), JSON.stringify(f.geom),
        f.bbox[0], f.bbox[1], f.bbox[2], f.bbox[3], now,
      ],
    ]);
    stmts.push(['INSERT OR IGNORE INTO feature_tiles (key, source_id, x, y) VALUES (?, ?, ?, ?)', [f.key, src.id, x, y]]);
  }
  stmts.push(['INSERT OR REPLACE INTO data_tiles (source_id, x, y, fetched, count) VALUES (?, ?, ?, ?, ?)', [src.id, x, y, now, feats.length]]);
  await db.batch(stmts);
}

export async function fetchedTileSet(sourceIds: string[]): Promise<Set<string>> {
  const db = await getDb();
  if (!sourceIds.length) return new Set();
  const rows = await db.all<{ source_id: string; x: number; y: number }>(
    `SELECT source_id, x, y FROM data_tiles WHERE source_id IN (${sourceIds.map(() => '?').join(',')})`,
    ...sourceIds,
  );
  return new Set(rows.map((r) => `${r.source_id}/${r.x}/${r.y}`));
}

export type SyncProgress = { done: number; total: number; features: number; current?: string };

/**
 * Make sure every data tile covering `b` is stored for every applicable
 * source. Returns the number of features written.
 */
export async function syncLandData(
  b: Bbox,
  sources: DataSource[],
  opts: { signal?: AbortSignal; onProgress?: (p: SyncProgress) => void; concurrency?: number; force?: boolean } = {},
): Promise<number> {
  const tiles = tilesForBbox(b, DATA_TILE_Z);
  const have = opts.force ? new Set<string>() : await fetchedTileSet(sources.map((s) => s.id));
  const jobs: { src: DataSource; x: number; y: number }[] = [];
  for (const src of sources) {
    for (const t of tiles) {
      const tb = tileToBbox(t.x, t.y, t.z);
      if (!bboxIntersects(src.bbox, tb)) continue;
      if (!have.has(`${src.id}/${t.x}/${t.y}`)) jobs.push({ src, x: t.x, y: t.y });
    }
  }
  let done = 0;
  let features = 0;
  const total = jobs.length;
  opts.onProgress?.({ done, total, features });
  let next = 0;
  const errors: string[] = [];
  const worker = async () => {
    while (next < jobs.length) {
      if (opts.signal?.aborted) return;
      const job = jobs[next++];
      try {
        const raw = await queryBbox(job.src, tileToBbox(job.x, job.y, DATA_TILE_Z), opts.signal);
        const norm = raw.map((f) => normalize(job.src, f)).filter((f): f is NormalizedFeature => !!f);
        await storeTile(job.src, job.x, job.y, norm);
        features += norm.length;
      } catch (e: any) {
        if (opts.signal?.aborted) return;
        errors.push(`${job.src.name}: ${e?.message ?? e}`);
      }
      done++;
      opts.onProgress?.({ done, total, features, current: job.src.name });
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 3 }, worker));
  if (opts.signal?.aborted) throw new Error('Cancelled');
  if (errors.length && errors.length === total) throw new Error(errors[0]);
  return features;
}

/**
 * Delete features no longer referenced by any stored tile —
 * except parcels you're tracking permission for, which are always kept.
 */
const DELETE_ORPHAN_FEATURES = `
  DELETE FROM features
   WHERE NOT EXISTS (SELECT 1 FROM feature_tiles ft WHERE ft.key = features.key)
     AND NOT EXISTS (SELECT 1 FROM landowner_contacts c WHERE c.feature_key = features.key)`;

/** Remove stored land data for tiles in `b` that aren't covered by any of `keep`. */
export async function pruneLandData(b: Bbox, keep: Bbox[]) {
  const db = await getDb();
  const keepSet = new Set<string>();
  for (const k of keep) for (const t of tilesForBbox(k, DATA_TILE_Z)) keepSet.add(`${t.x}/${t.y}`);
  const drop = tilesForBbox(b, DATA_TILE_Z).filter((t) => !keepSet.has(`${t.x}/${t.y}`));
  const stmts: [string, SqlValue[]][] = [];
  for (const t of drop) {
    stmts.push(['DELETE FROM feature_tiles WHERE x = ? AND y = ?', [t.x, t.y]]);
    stmts.push(['DELETE FROM data_tiles WHERE x = ? AND y = ?', [t.x, t.y]]);
  }
  stmts.push([DELETE_ORPHAN_FEATURES, []]);
  await db.batch(stmts);
}

/** Drop everything cached while browsing that isn't part of a saved download. */
export async function clearBrowseCache(regionBboxes: Bbox[]) {
  const db = await getDb();
  const keepSet = new Set<string>();
  for (const k of regionBboxes) for (const t of tilesForBbox(k, DATA_TILE_Z)) keepSet.add(`${t.x}/${t.y}`);
  const rows = await db.all<{ x: number; y: number }>('SELECT DISTINCT x, y FROM data_tiles');
  // records saved from search by older versions (not tied to a tile)
  const stmts: [string, SqlValue[]][] = [['DELETE FROM feature_tiles WHERE x = -1 AND y = -1', []]];
  for (const r of rows) {
    if (keepSet.has(`${r.x}/${r.y}`)) continue;
    stmts.push(['DELETE FROM feature_tiles WHERE x = ? AND y = ?', [r.x, r.y]]);
    stmts.push(['DELETE FROM data_tiles WHERE x = ? AND y = ?', [r.x, r.y]]);
  }
  stmts.push([DELETE_ORPHAN_FEATURES, []]);
  await db.batch(stmts);
}
