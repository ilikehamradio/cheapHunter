/**
 * Pulls parcel + public-land polygons from public ArcGIS REST services and
 * stores them in SQLite so they can be viewed, tapped and searched offline.
 *
 * Data is fetched on a fixed z13 tile grid (~5 km squares). A tile is fetched
 * once per source and remembered in `data_tiles`, so overlapping downloads and
 * casual browsing never re-download the same area.
 */
import { getDb, listCustomSources } from './db';
import { DATA_TILE_Z, bboxOfGeometry, geometryAcres, tileToBbox, tilesForBbox } from './geo';
import { publicLandClass, MANAGER_NAMES } from './publicLand';
import { BUILTIN_SOURCES, bboxIntersects, outFieldsFor, type Bbox, type DataSource } from './sources';

const PAGE_SIZE = 1000;
const MAX_PAGES_PER_TILE = 40;
const USER_AGENT = 'CheapHunter/1.0 (offline land map)';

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
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json?.error) throw new Error(json.error.message ?? 'Service error');
      return json;
    } catch (e) {
      lastErr = e;
      if (signal?.aborted) throw new Error('Cancelled');
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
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
  const outFields = outFieldsFor(src).join(',') || '*';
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

/** Search a source online by owner name. */
export async function queryOwnerOnline(src: DataSource, name: string, signal?: AbortSignal) {
  const field = src.fields.owner[0];
  if (!field) return [];
  // identify-only services (e.g. Texas) disable find/query, so owner search works on downloaded data only
  if (src.protocol === 'identify') return [];
  const safe = name.toUpperCase().replace(/'/g, "''");
  const url =
    `${src.url}/query?` +
    qs({
      where: `UPPER(${field}) LIKE '%${safe}%'`,
      outFields: outFieldsFor(src).join(','),
      returnGeometry: true,
      outSR: 4326,
      geometryPrecision: 6,
      resultRecordCount: 25,
      f: 'geojson',
    });
  const json = await fetchJson(url, signal, 30000);
  return (json.features ?? []) as GeoJSON.Feature[];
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

function join(props: Record<string, any>, names?: string[]) {
  if (!names) return '';
  const parts = names.map((n) => clean(props[n])).filter(Boolean);
  // de-dup when a full-address field repeats its own parts
  return parts.filter((p, i) => parts.indexOf(p) === i).join(', ');
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export type NormalizedFeature = {
  key: string;
  kind: 'parcel' | 'public';
  owner: string;
  owner2: string;
  mail: string;
  site: string;
  acres: number | null;
  parcelNo: string;
  county: string;
  value: number | null;
  legal: string;
  cls: string;
  access: string;
  unitName: string;
  attrs: Record<string, any>;
  geom: GeoJSON.Geometry;
  bbox: Bbox;
};

/**
 * Some layers split co-owners across two fields ("KIRBY JAMES T &" + "LILLIAN M").
 * When the first ends with "&"/"AND", the second is the rest of the name, not a c/o line.
 */
export function joinOwners(owner: string, owner2: string): { owner: string; owner2: string } {
  if (owner2 && /(&|\bAND)\s*$/i.test(owner)) return { owner: `${owner} ${owner2}`.replace(/\s+/g, ' ').trim(), owner2: '' };
  return { owner, owner2 };
}

export function normalize(src: DataSource, f: GeoJSON.Feature): NormalizedFeature | null {
  if (!f.geometry || (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon')) return null;
  const p = (f.properties ?? {}) as Record<string, any>;
  const fm = src.fields;
  const parcelNo = fm.parcelId ? clean(p[fm.parcelId]) : '';
  const bbox = bboxOfGeometry(f.geometry);
  const id = f.id ?? p.OBJECTID ?? p.objectid ?? p.FID ?? (parcelNo || bbox.map((v) => v.toFixed(5)).join('_'));
  let acres = fm.acres ? num(p[fm.acres]) : null;
  if (acres === null && fm.sqft) {
    const sq = num(p[fm.sqft]);
    if (sq) acres = sq / 43560;
  }
  if (acres === null || acres <= 0) acres = geometryAcres(f.geometry);

  if (src.kind === 'public') {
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
  return {
    key: `${src.id}:${id}`,
    kind: 'parcel',
    ...joinOwners(pick(p, fm.owner), pick(p, fm.owner2)),
    mail: join(p, fm.mail),
    site: join(p, fm.site),
    acres,
    parcelNo,
    county: fm.county ? clean(p[fm.county]) : '',
    value: fm.value ? num(p[fm.value]) : null,
    legal: fm.legal ? clean(p[fm.legal]) : '',
    cls: 'private',
    access: '',
    unitName: '',
    attrs: p,
    geom: f.geometry,
    bbox,
  };
}

// ---------- storage ----------

async function storeTile(src: DataSource, x: number, y: number, feats: NormalizedFeature[]) {
  const db = await getDb();
  const now = Date.now();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const ins = await txn.prepareAsync(
      `INSERT OR REPLACE INTO features
        (key, kind, source_id, owner, owner2, mail, site, acres, parcel_no, county, value, legal, cls, access, unit_name, attrs, geom, minx, miny, maxx, maxy, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const link = await txn.prepareAsync(
      'INSERT OR IGNORE INTO feature_tiles (key, source_id, x, y) VALUES (?, ?, ?, ?)',
    );
    try {
      for (const f of feats) {
        await ins.executeAsync(
          f.key, f.kind, src.id, f.owner || null, f.owner2 || null, f.mail || null, f.site || null,
          f.acres, f.parcelNo || null, f.county || null, f.value, f.legal || null, f.cls, f.access || null,
          f.unitName || null, JSON.stringify(f.attrs), JSON.stringify(f.geom),
          f.bbox[0], f.bbox[1], f.bbox[2], f.bbox[3], now,
        );
        await link.executeAsync(f.key, src.id, x, y);
      }
    } finally {
      await ins.finalizeAsync();
      await link.finalizeAsync();
    }
    await txn.runAsync(
      'INSERT OR REPLACE INTO data_tiles (source_id, x, y, fetched, count) VALUES (?, ?, ?, ?, ?)',
      src.id, x, y, now, feats.length,
    );
  });
}

/** Save one feature found by online search so it can be opened and kept offline. */
export async function storeSingleFeature(n: NormalizedFeature, sourceId: string): Promise<Bbox> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO features
      (key, kind, source_id, owner, owner2, mail, site, acres, parcel_no, county, value, legal, cls, access, unit_name, attrs, geom, minx, miny, maxx, maxy, updated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    n.key, n.kind, sourceId, n.owner || null, n.owner2 || null, n.mail || null, n.site || null, n.acres, n.parcelNo || null,
    n.county || null, n.value, n.legal || null, n.cls, n.access || null, n.unitName || null, JSON.stringify(n.attrs), JSON.stringify(n.geom),
    n.bbox[0], n.bbox[1], n.bbox[2], n.bbox[3], Date.now(),
  );
  // x/y = -1 marks "saved from search" (not tied to a map tile)
  await db.runAsync('INSERT OR IGNORE INTO feature_tiles (key, source_id, x, y) VALUES (?, ?, -1, -1)', n.key, sourceId);
  return n.bbox;
}

export async function fetchedTileSet(sourceIds: string[]): Promise<Set<string>> {
  const db = await getDb();
  if (!sourceIds.length) return new Set();
  const rows = await db.getAllAsync<{ source_id: string; x: number; y: number }>(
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
 * Delete features no longer referenced by any stored tile or search result —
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
  await db.withTransactionAsync(async () => {
    for (const t of drop) {
      await db.runAsync('DELETE FROM feature_tiles WHERE x = ? AND y = ?', t.x, t.y);
      await db.runAsync('DELETE FROM data_tiles WHERE x = ? AND y = ?', t.x, t.y);
    }
    await db.runAsync(DELETE_ORPHAN_FEATURES);
  });
}

/** Drop everything cached while browsing that isn't part of a saved download. */
export async function clearBrowseCache(regionBboxes: Bbox[]) {
  const db = await getDb();
  const keepSet = new Set<string>();
  for (const k of regionBboxes) for (const t of tilesForBbox(k, DATA_TILE_Z)) keepSet.add(`${t.x}/${t.y}`);
  const rows = await db.getAllAsync<{ x: number; y: number }>('SELECT DISTINCT x, y FROM data_tiles');
  await db.withTransactionAsync(async () => {
    // parcels saved from online owner search (not tied to a tile)
    await db.runAsync('DELETE FROM feature_tiles WHERE x = -1 AND y = -1');
    for (const r of rows) {
      if (keepSet.has(`${r.x}/${r.y}`)) continue;
      await db.runAsync('DELETE FROM feature_tiles WHERE x = ? AND y = ?', r.x, r.y);
      await db.runAsync('DELETE FROM data_tiles WHERE x = ? AND y = ?', r.x, r.y);
    }
    await db.runAsync(DELETE_ORPHAN_FEATURES);
  });
}
