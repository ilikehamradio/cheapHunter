import type { Bbox, DataSource } from '../../src/lib/sources';

// ---- in-memory stand-in for the SQLite layer ----
const mockStore = {
  features: new Map<string, any[]>(),
  links: new Set<string>(),
  tiles: new Map<string, number>(),
};
jest.mock('../../src/lib/db', () => {
  const txn = {
    prepareAsync: async (sql: string) => ({
      executeAsync: async (...args: any[]) => {
        if (sql.includes('INTO features')) mockStore.features.set(args[0], args);
        else mockStore.links.add(`${args[0]}|${args[2]}|${args[3]}`);
      },
      finalizeAsync: async () => {},
    }),
    runAsync: async (_sql: string, source: string, x: number, y: number, _t: number, count: number) => {
      mockStore.tiles.set(`${source}/${x}/${y}`, count);
    },
  };
  return {
    getDb: async () => ({
      withExclusiveTransactionAsync: async (fn: (t: typeof txn) => Promise<void>) => fn(txn),
      getAllAsync: async (_sql: string, ...ids: string[]) =>
        [...mockStore.tiles.keys()].map((k) => k.split('/')).filter(([s]) => ids.includes(s)).map(([source_id, x, y]) => ({ source_id, x: +x, y: +y })),
      runAsync: async () => ({}),
    }),
    listCustomSources: async () => [],
  };
});

import {
  esriRingsToGeoJSON, joinOwners, normalize, queryBbox, queryOwnerOnline, sourcesForBbox, syncLandData,
} from '../../src/lib/landData';
import { BUILTIN_SOURCES } from '../../src/lib/sources';

const src = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id)!;
const square = (x: number, y: number, d = 0.001): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]],
});

// ---- fetch mock ----
type Handler = (url: string) => any;
let handler: Handler;
const calls: string[] = [];
beforeEach(() => {
  calls.length = 0;
  mockStore.features.clear();
  mockStore.links.clear();
  mockStore.tiles.clear();
  (global as any).fetch = jest.fn(async (url: string) => {
    calls.push(url);
    const body = handler(url);
    if (body instanceof Error) throw body;
    return { ok: true, status: 200, json: async () => body } as any;
  });
});
const param = (url: string, k: string) => new URL(url).searchParams.get(k);

describe('joinOwners', () => {
  test.each([
    ['KIRBY JAMES T &', 'LILLIAN L & TOMMY KIRBY', 'KIRBY JAMES T & LILLIAN L & TOMMY KIRBY', ''],
    ['SMITH JOHN AND', 'MARY', 'SMITH JOHN AND MARY', ''],
    ['MILLER JASON RAY', 'C/O HARVEY M TEMPLETON', 'MILLER JASON RAY', 'C/O HARVEY M TEMPLETON'],
    ['HOLLAND', '', 'HOLLAND', ''],
    ['SANDERS & ', '', 'SANDERS & ', ''],
  ])('%p + %p', (o1, o2, owner, owner2) => {
    expect(joinOwners(o1, o2)).toEqual({ owner, owner2 });
  });
});

describe('esriRingsToGeoJSON', () => {
  const cw = [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]; // clockwise = outer in Esri JSON
  const ccwHole = [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]];
  const cw2 = [[20, 20], [20, 30], [30, 30], [30, 20], [20, 20]];

  test('one outer ring → Polygon', () => {
    expect(esriRingsToGeoJSON([cw])).toEqual({ type: 'Polygon', coordinates: [cw] });
  });

  test('outer + hole → Polygon with the hole attached', () => {
    expect(esriRingsToGeoJSON([cw, ccwHole])).toEqual({ type: 'Polygon', coordinates: [cw, ccwHole] });
  });

  test('two outers → MultiPolygon, holes go to the ring that contains them', () => {
    const holeIn2 = [[22, 22], [24, 22], [24, 24], [22, 24], [22, 22]];
    const g = esriRingsToGeoJSON([cw, cw2, holeIn2]) as GeoJSON.MultiPolygon;
    expect(g.type).toBe('MultiPolygon');
    expect(g.coordinates[0]).toEqual([cw]);
    expect(g.coordinates[1]).toEqual([cw2, holeIn2]);
  });

  test('all counter-clockwise (non-conforming servers) → treated as outers', () => {
    expect(esriRingsToGeoJSON([ccwHole])).toEqual({ type: 'Polygon', coordinates: [ccwHole] });
  });

  test('degenerate rings are dropped; nothing usable → null', () => {
    expect(esriRingsToGeoJSON([[[0, 0], [1, 1], [0, 0]]])).toBeNull();
    expect(esriRingsToGeoJSON([])).toBeNull();
  });
});

describe('normalize', () => {
  test('rejects non-polygon geometry', () => {
    expect(normalize(src('nc'), { type: 'Feature', id: 1, properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } })).toBeNull();
    expect(normalize(src('nc'), { type: 'Feature', id: 1, properties: {}, geometry: null as any })).toBeNull();
  });

  test('NC parcel: owner, joined mailing address, acres, value, county', () => {
    const n = normalize(src('nc'), {
      type: 'Feature',
      id: 42,
      geometry: square(-79.6, 35.6),
      properties: {
        ownname: 'UPCHURCH, SHERRY B', ownname2: null, mailadd: '6012 CLINT CAVINESS RD', munit: '', mcity: 'RAMSEUR',
        mstate: 'NC', mzip: '27316', siteadd: 'CLINT CAVINESS RD', scity: 'RAMSEUR', gisacres: 68.3, parno: '7660',
        cntyname: 'Randolph', parval: '125000', legdecfull: 'TRACT 4',
      },
    })!;
    expect(n.key).toBe('nc:42');
    expect(n.kind).toBe('parcel');
    expect(n.cls).toBe('private');
    expect(n.owner).toBe('UPCHURCH, SHERRY B');
    expect(n.mail).toBe('6012 CLINT CAVINESS RD, RAMSEUR, NC, 27316');
    expect(n.site).toBe('CLINT CAVINESS RD, RAMSEUR');
    expect(n.acres).toBe(68.3);
    expect(n.value).toBe(125000);
    expect(n.county).toBe('Randolph');
    expect(n.parcelNo).toBe('7660');
    [-79.6, 35.6, -79.599, 35.601].forEach((v, i) => expect(n.bbox[i]).toBeCloseTo(v, 9));
  });

  test('Florida: acres derived from land square feet', () => {
    const n = normalize(src('fl'), { type: 'Feature', id: 1, geometry: square(-82.2, 29.9), properties: { OWN_NAME: 'ADLER', LND_SQFOOT: 435600 } })!;
    expect(n.acres).toBeCloseTo(10, 5);
  });

  test('missing/zero acreage falls back to the polygon area', () => {
    const n = normalize(src('tn'), { type: 'Feature', id: 1, geometry: square(-85.36, 35.918, 0.002), properties: { OWNER: 'X', DEEDAC: 0 } })!;
    expect(n.acres!).toBeGreaterThan(8);
    expect(n.acres!).toBeLessThan(13);
  });

  test('Tennessee: co-owner split across OWNER/OWNER2 is joined', () => {
    const n = normalize(src('tn'), {
      type: 'Feature', id: 7, geometry: square(-85.36, 35.918),
      properties: { OWNER: 'KIRBY JAMES T &', OWNER2: 'LILLIAN L & TOMMY KIRBY', ADDRESS: 'REX LN', DEEDAC: 18.92, COUNTY_NAME: 'White' },
    })!;
    expect(n.owner).toBe('KIRBY JAMES T & LILLIAN L & TOMMY KIRBY');
    expect(n.owner2).toBe('');
    expect(n.mail).toBe('');
  });

  test('"null" strings, blanks and duplicate address parts are cleaned', () => {
    const n = normalize(src('tx'), {
      type: 'Feature', id: 1, geometry: square(-98.9, 30.3),
      properties: { OWNER_NAME: 'Null', NAME_CARE: '  ', MAIL_LINE1: 'PO BOX 1', MAIL_LINE2: 'PO BOX 1', MAIL_CITY: 'AUSTIN', MAIL_STAT: 'TX', MAIL_ZIP: '78701' },
    })!;
    expect(n.owner).toBe('');
    expect(n.mail).toBe('PO BOX 1, AUSTIN, TX, 78701');
  });

  test('falls back through id sources: feature id, OBJECTID, parcel id', () => {
    const g = square(0, 0);
    expect(normalize(src('nc'), { type: 'Feature', id: 9, geometry: g, properties: {} })!.key).toBe('nc:9');
    expect(normalize(src('nc'), { type: 'Feature', geometry: g, properties: { OBJECTID: 3 } } as any)!.key).toBe('nc:3');
    expect(normalize(src('nc'), { type: 'Feature', geometry: g, properties: { parno: 'P-1' } } as any)!.key).toBe('nc:P-1');
  });

  test('PAD-US: agency code becomes a name, color class and access', () => {
    const n = normalize(src('padus'), {
      type: 'Feature', id: 5, geometry: square(-110.9, 43.5),
      properties: { Own_Name: 'USFS', Mang_Name: 'USFS', Mang_Type: 'FED', Unit_Nm: 'Teton National Forest', Pub_Access: 'OA', GIS_Acres: 1660590, Des_Tp: 'NF', State_Nm: 'WY' },
    })!;
    expect(n.kind).toBe('public');
    expect(n.owner).toBe('U.S. Forest Service');
    expect(n.cls).toBe('usfs');
    expect(n.access).toBe('OA');
    expect(n.unitName).toBe('Teton National Forest');
  });

  test('TWRA: single-agency layer uses its fixed manager and class', () => {
    const n = normalize(src('twra'), {
      type: 'Feature', id: 1, geometry: square(-84.85, 36.05),
      properties: { NAME: 'Catoosa WMA - Crooked Fork', CATEGORY: 'WMA', ACRES_CALC: 77699.9 },
    })!;
    expect(n.owner).toBe('Tennessee Wildlife Resources Agency');
    expect(n.cls).toBe('state');
    expect(n.unitName).toBe('Catoosa WMA - Crooked Fork');
  });

  test.each(BUILTIN_SOURCES.map((s) => [s.id, s] as const))('%s normalizes a feature built from its own field map', (_id, s) => {
    const props: Record<string, unknown> = {};
    const fm = s.fields;
    for (const f of [...fm.owner, ...(fm.mail ?? []), ...(fm.site ?? [])]) props[f] = `VAL_${f}`;
    if (fm.acres) props[fm.acres] = 12.5;
    if (fm.unitName) props[fm.unitName] = 'Unit';
    const n = normalize(s, { type: 'Feature', id: 1, geometry: square(s.bbox[0] + 0.5, s.bbox[1] + 0.5), properties: props })!;
    expect(n).not.toBeNull();
    expect(n.key).toBe(`${s.id}:1`);
    expect(n.kind).toBe(s.kind);
    if (s.kind === 'parcel' && fm.owner.length) expect(n.owner).toContain('VAL_');
    if (fm.mail?.length) expect(n.mail).toContain('VAL_');
    if (fm.acres) expect(n.acres).toBe(12.5);
  });
});

describe('queryBbox — FeatureServer query protocol', () => {
  const b: Bbox = [-79.61, 35.6, -79.6, 35.61];
  const page = (n: number, start = 0) => ({
    type: 'FeatureCollection',
    features: Array.from({ length: n }, (_, i) => ({ type: 'Feature', id: start + i, properties: {}, geometry: square(-79.605, 35.605) })),
  });

  test('sends an envelope query in WGS84 asking for GeoJSON with only mapped fields', async () => {
    handler = () => page(3);
    const feats = await queryBbox(src('nc'), b);
    expect(feats).toHaveLength(3);
    const u = calls[0];
    expect(u.startsWith(`${src('nc').url}/query?`)).toBe(true);
    expect(param(u, 'f')).toBe('geojson');
    expect(param(u, 'geometryType')).toBe('esriGeometryEnvelope');
    expect(param(u, 'inSR')).toBe('4326');
    expect(param(u, 'outSR')).toBe('4326');
    expect(param(u, 'geometry')).toBe('-79.610000,35.600000,-79.600000,35.610000');
    const fields = param(u, 'outFields')!.split(',');
    expect(fields).toEqual(expect.arrayContaining(['ownname', 'mailadd', 'gisacres']));
    expect(fields).not.toContain('*');
  });

  test('pages with resultOffset until a short page', async () => {
    handler = (url) => (param(url, 'resultOffset') === '0' ? page(1000) : page(250, 1000));
    expect(await queryBbox(src('nc'), b)).toHaveLength(1250);
    expect(calls.map((u) => param(u, 'resultOffset'))).toEqual(['0', '1000']);
  });

  test('keeps paging while exceededTransferLimit is set', async () => {
    let n = 0;
    handler = () => ({ ...page(400, n * 400), exceededTransferLimit: n++ < 2 });
    expect(await queryBbox(src('nc'), b)).toHaveLength(1200);
    expect(calls).toHaveLength(3);
  });

  test('stops on an empty page', async () => {
    handler = () => ({ features: [], exceededTransferLimit: true });
    expect(await queryBbox(src('nc'), b)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  test('PAD-US is requested with coarser generalization', async () => {
    handler = () => page(1);
    await queryBbox(src('padus'), b);
    expect(param(calls[0], 'maxAllowableOffset')).toBe('0.00005');
  });

  test('a service error message is surfaced after retries', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    handler = () => ({ error: { code: 400, message: 'Invalid query' } });
    const p = queryBbox(src('nc'), b);
    const assertion = expect(p).rejects.toThrow('Invalid query');
    for (let i = 0; i < 5; i++) await jest.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(calls).toHaveLength(3); // 3 attempts
    jest.useRealTimers();
  });

  test('a cancelled signal stops immediately', async () => {
    handler = () => page(1);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(queryBbox(src('nc'), b, ctrl.signal)).rejects.toThrow('Cancelled');
  });
});

describe('queryBbox — MapServer identify protocol (Texas)', () => {
  const b: Bbox = [-99, 30.2, -98.8, 30.4];
  const result = (id: number) => ({
    attributes: { objectid: String(id), OWNER_NAME: `OWNER ${id}` },
    geometry: { rings: [[[-98.9, 30.3], [-98.9, 30.301], [-98.899, 30.301], [-98.899, 30.3], [-98.9, 30.3]]] },
  });

  test('uses identify on the MapServer, converts Esri rings, keeps attributes', async () => {
    handler = () => ({ results: [result(1), result(2)] });
    const feats = await queryBbox(src('tx'), b);
    expect(calls[0]).toContain('/MapServer/identify?');
    expect(param(calls[0], 'layers')).toBe('all:0');
    expect(param(calls[0], 'tolerance')).toBe('0');
    expect(feats).toHaveLength(2);
    expect(feats[0].geometry.type).toBe('Polygon');
    expect(feats[0].properties!.OWNER_NAME).toBe('OWNER 1');
  });

  test('a capped response (2000) is split into quadrants and de-duplicated', async () => {
    handler = (url) => {
      const env = param(url, 'geometry')!.split(',').map(Number);
      const full = env[2] - env[0] > 0.15;
      // the full box is capped; each quadrant returns 3 features, one shared by all quadrants
      return full ? { results: Array.from({ length: 2000 }, (_, i) => result(i)) } : { results: [result(99999), result(env[0] * 1000), result(env[1] * 1000)] };
    };
    const feats = await queryBbox(src('tx'), b);
    expect(calls).toHaveLength(5); // 1 capped + 4 quadrants
    expect(feats.filter((f) => f.id === '99999')).toHaveLength(1);
  });

  test('online owner search is not attempted for identify-only services', async () => {
    handler = () => ({});
    expect(await queryOwnerOnline(src('tx'), 'KRAMER')).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe('queryOwnerOnline', () => {
  test('builds a case-insensitive LIKE and escapes quotes', async () => {
    handler = () => ({ features: [] });
    await queryOwnerOnline(src('nc'), "o'brien");
    expect(param(calls[0], 'where')).toBe("UPPER(ownname) LIKE '%O''BRIEN%'");
    expect(param(calls[0], 'resultRecordCount')).toBe('25');
  });
});

describe('sourcesForBbox', () => {
  const sparta: Bbox = [-85.5, 35.9, -85.4, 36.0];

  test('Tennessee gets TN parcels, TWRA and PAD-US — not other states', () => {
    expect(sourcesForBbox(BUILTIN_SOURCES, sparta, {}).map((s) => s.id).sort()).toEqual(['padus', 'tn', 'twra']);
  });

  test('disabled sources are skipped', () => {
    expect(sourcesForBbox(BUILTIN_SOURCES, sparta, { twra: false }).map((s) => s.id).sort()).toEqual(['padus', 'tn']);
  });
});

describe('syncLandData', () => {
  const sparta: Bbox = [-85.37, 35.91, -85.35, 35.925];
  const tn = src('tn');
  const fc = (ids: number[]) => ({
    features: ids.map((id) => ({ type: 'Feature', id, properties: { OWNER: `O${id}` }, geometry: square(-85.36, 35.918) })),
  });

  test('fetches each missing tile once, stores features and links, reports progress', async () => {
    handler = () => fc([1, 2]);
    const progress: number[] = [];
    const n = await syncLandData(sparta, [tn], { onProgress: (p) => progress.push(p.done) });
    expect(n).toBe(2 * calls.length);
    expect(mockStore.features.size).toBe(2); // same ids across tiles → upserted
    expect(mockStore.tiles.size).toBe(calls.length);
    expect(progress[0]).toBe(0);
    expect(progress[progress.length - 1]).toBe(calls.length);
  });

  test('already-fetched tiles are skipped unless forced', async () => {
    handler = () => fc([1]);
    await syncLandData(sparta, [tn]);
    const first = calls.length;
    await syncLandData(sparta, [tn]);
    expect(calls.length).toBe(first);
    await syncLandData(sparta, [tn], { force: true });
    expect(calls.length).toBe(first * 2);
  });

  test('a source whose coverage does not touch the area is not queried', async () => {
    handler = () => fc([1]);
    await syncLandData(sparta, [src('mt')]);
    expect(calls).toHaveLength(0);
  });

  test('errors on some tiles do not fail the sync; all tiles failing does', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    handler = () => new Error('offline');
    const p = syncLandData(sparta, [tn], { concurrency: 1 });
    const assertion = expect(p).rejects.toThrow('offline');
    for (let i = 0; i < 40; i++) await jest.advanceTimersByTimeAsync(5000);
    await assertion;
    jest.useRealTimers();
  });

  test('cancelling rejects with Cancelled', async () => {
    const ctrl = new AbortController();
    handler = () => {
      ctrl.abort();
      return fc([1]);
    };
    await expect(syncLandData(sparta, [tn], { signal: ctrl.signal, concurrency: 1 })).rejects.toThrow('Cancelled');
  });
});

// keep TS happy about the unused type import in some editors
export type _T = DataSource;
