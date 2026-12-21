/**
 * Offline storage: basemap tile downloads/deletes, bundled glyphs, land-data
 * pruning (real SQL), and the offline-area download lifecycle.
 */
import { readFileSync } from 'node:fs';
import { buildStyle, deleteAllTiles, deleteTiles, downloadTiles, loadTile, MIN_OFFLINE_ZOOM } from '../../src/lib/basemaps';
import { getDb } from '../../src/lib/db';
import { tilesForBbox } from '../../src/lib/geo';
import { clearBrowseCache, pruneLandData, syncLandData } from '../../src/lib/landData';
import { downloads as regionsStore } from '../../src/lib/regions';
import { BUILTIN_SOURCES, type Bbox } from '../../src/lib/sources';
import { downloads, failDownload, files } from '../helpers/fakeFiles';

const small: Bbox = [-88.28, 35.56, -88.26, 35.575]; // a few hundred acres in rural West Tennessee
const tileFiles = () => [...files.keys()].filter((k) => k.startsWith('tiles/'));
const tn = BUILTIN_SOURCES.find((s) => s.id === 'tn')!;

beforeEach(async () => {
  const db = await getDb();
  for (const t of ['features', 'feature_tiles', 'data_tiles', 'regions']) await db.run(`DELETE FROM ${t}`);
});

describe('bundled label font', () => {
  test('ships in public/ at the path the map style points at', () => {
    const f = readFileSync('public/glyphs/OpenSansSemibold/0-255.pbf');
    expect(f.byteLength).toBeGreaterThan(50_000);
    expect(buildStyle('topo', 'https://localhost').glyphs).toBe('https://localhost/glyphs/{fontstack}/{range}.pbf');
  });
});

describe('loadTile (offline first, then the network)', () => {
  test('serves a downloaded tile from storage without touching the network', async () => {
    files.set('tiles/topo/14/4402/6526.t', new Uint8Array([1, 2, 3]));
    (global as any).fetch = vi.fn();
    const buf = await loadTile('chtile://topo/14/4402/6526');
    expect(new Uint8Array(buf)).toEqual(new Uint8Array([1, 2, 3]));
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  test('falls back to the USGS server (z/y/x order) when the tile is not stored', async () => {
    (global as any).fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([9]).buffer }));
    const buf = await loadTile('chtile://imagery/14/4402/6526');
    expect(new Uint8Array(buf)).toEqual(new Uint8Array([9]));
    expect((global as any).fetch).toHaveBeenCalledWith(
      'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/14/6526/4402',
      expect.anything(),
    );
  });

  test('a missing tile with no network fails (the map just leaves it blank)', async () => {
    (global as any).fetch = vi.fn(async () => ({ ok: false, status: 404 }));
    await expect(loadTile('chtile://topo/1/0/0')).rejects.toThrow('HTTP 404');
  });
});

describe('downloadTiles', () => {
  test('downloads every tile from z6 to the max zoom into tiles/{id}/{z}/{x}/{y}.t', async () => {
    const expected = Array.from({ length: 14 - MIN_OFFLINE_ZOOM + 1 }, (_, i) => tilesForBbox(small, MIN_OFFLINE_ZOOM + i).length).reduce((a, b) => a + b);
    const p = await downloadTiles(small, 14, ['topo']);
    expect(p).toMatchObject({ done: expected, total: expected, failed: 0 });
    expect(p.bytes).toBe(expected * 1000);
    expect(tileFiles()).toHaveLength(expected);
    expect(downloads[0]).toMatch(/^https:\/\/basemap\.nationalmap\.gov\/arcgis\/rest\/services\/USGSTopo\/MapServer\/tile\/\d+\/\d+\/\d+$/);
    // the URL is z/y/x (ArcGIS) while the file path is z/x/y (MapLibre)
    const [, z, y, x] = downloads[0].match(/tile\/(\d+)\/(\d+)\/(\d+)$/)!;
    expect(files.has(`tiles/topo/${z}/${x}/${y}.t`)).toBe(true);
  });

  test('tiles already on disk are not downloaded again (shared between areas)', async () => {
    await downloadTiles(small, 13, ['topo']);
    const first = downloads.length;
    const p = await downloadTiles(small, 13, ['topo']);
    expect(downloads.length).toBe(first);
    expect(p.done).toBe(first);
    expect(p.bytes).toBe(0);
  });

  test('two basemaps double the tiles; zoom is capped at the basemap max', async () => {
    const a = await downloadTiles(small, 13, ['topo', 'imagery']);
    expect(new Set(downloads.map((u) => u.split('/services/')[1].split('/')[0]))).toEqual(new Set(['USGSTopo', 'USGSImageryOnly']));
    const capped = await downloadTiles(small, 20, ['relief']);
    expect(capped.total).toBe(a.total / 2 + tilesForBbox(small, 14).length + tilesForBbox(small, 15).length + tilesForBbox(small, 16).length);
  });

  test('missing tiles (HTTP 404) are counted, not fatal', async () => {
    failDownload.match = /\/tile\/13\//;
    const p = await downloadTiles(small, 13, ['topo']);
    expect(p.failed).toBe(tilesForBbox(small, 13).length);
    expect(p.done).toBe(p.total);
  });

  test('progress is reported and ends at 100%', async () => {
    const seen: number[] = [];
    await downloadTiles(small, 12, ['topo'], { onProgress: (p) => seen.push(p.done / p.total) });
    expect(seen[seen.length - 1]).toBe(1);
  });

  test('a cancelled download rejects', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(downloadTiles(small, 12, ['topo'], { signal: ctrl.signal })).rejects.toThrow('Cancelled');
  });
});

describe('deleteTiles', () => {
  test('keeps tiles another saved area still needs', async () => {
    const other: Bbox = [-88.27, 35.565, -88.25, 35.58]; // overlaps `small`
    await downloadTiles(small, 13, ['topo']);
    await downloadTiles(other, 13, ['topo']);
    await deleteTiles(small, 13, ['topo'], [{ bbox: other, maxZoom: 13, basemaps: ['topo'] }]);
    const left = new Set(tileFiles());
    for (let z = MIN_OFFLINE_ZOOM; z <= 13; z++) {
      for (const t of tilesForBbox(other, z)) expect(left.has(`tiles/topo/${z}/${t.x}/${t.y}.t`)).toBe(true);
    }
    const onlySmall = tilesForBbox(small, 13).filter((t) => !tilesForBbox(other, 13).some((o) => o.x === t.x && o.y === t.y));
    for (const t of onlySmall) expect(left.has(`tiles/topo/13/${t.x}/${t.y}.t`)).toBe(false);
  });

  test('a kept area at a lower max zoom does not protect higher-zoom tiles', async () => {
    await downloadTiles(small, 14, ['topo']);
    await deleteTiles(small, 14, ['topo'], [{ bbox: small, maxZoom: 12, basemaps: ['topo'] }]);
    expect(tileFiles().some((k) => k.includes('/topo/14/'))).toBe(false);
    expect(tileFiles().some((k) => k.includes('/topo/12/'))).toBe(true);
  });

  test('deleteAllTiles wipes everything', async () => {
    await downloadTiles(small, 12, ['topo']);
    await deleteAllTiles();
    expect(tileFiles()).toEqual([]);
  });
});

describe('land data pruning (real SQL)', () => {
  const fc = (ids: number[]) => ({
    features: ids.map((id) => ({ type: 'Feature', id, properties: { PARCELID: `P${id}` }, geometry: { type: 'Polygon', coordinates: [[[-88.27, 35.57], [-88.269, 35.57], [-88.269, 35.571], [-88.27, 35.57]]] } })),
  });
  beforeEach(() => {
    (global as any).fetch = vi.fn(async () => ({ ok: true, json: async () => fc([1, 2]) }));
  });
  const count = async (sql: string) => (await (await getDb()).first<{ n: number }>(sql))!.n;

  test('pruning an area drops its tiles and orphaned features, keeping shared ones', async () => {
    const far: Bbox = [-88.4, 35.7, -88.39, 35.71];
    await syncLandData(small, [tn]);
    await syncLandData(far, [tn]);
    expect(await count('SELECT COUNT(*) n FROM features')).toBe(2); // same ids everywhere → 2 rows
    await pruneLandData(small, [far]);
    expect(await count('SELECT COUNT(*) n FROM features')).toBe(2); // still referenced by `far`
    await pruneLandData(far, []);
    expect(await count('SELECT COUNT(*) n FROM features')).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM data_tiles')).toBe(0);
  });

  test('parcels you track permission for survive pruning and cache clears', async () => {
    await syncLandData(small, [tn]);
    const db = await getDb();
    await db.run(`INSERT INTO landowner_contacts (feature_key, owner, status, updated) VALUES ('tn:1', NULL, 'granted', 0)`);
    await pruneLandData(small, []);
    expect(await count('SELECT COUNT(*) n FROM features')).toBe(1);
    expect(await count(`SELECT COUNT(*) n FROM features WHERE key = 'tn:1'`)).toBe(1);
    await clearBrowseCache([]);
    expect(await count(`SELECT COUNT(*) n FROM features WHERE key = 'tn:1'`)).toBe(1);
    await db.run('DELETE FROM landowner_contacts');
  });

  test('clearBrowseCache keeps saved areas, drops browsing leftovers and search pins', async () => {
    const browsed: Bbox = [-88.4, 35.7, -88.39, 35.71];
    await syncLandData(small, [tn]);
    await syncLandData(browsed, [tn]);
    // a parcel an older version saved from search (not tied to a map tile)
    const db = await getDb();
    await db.run(`INSERT INTO features (key, kind, source_id, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:search', 'parcel', 'tn', '{}', 0, 0, 1, 1, 0)`);
    await db.run(`INSERT INTO feature_tiles (key, source_id, x, y) VALUES ('tn:search', 'tn', -1, -1)`);
    await clearBrowseCache([small]);
    const tilesLeft = await (await getDb()).all<{ x: number; y: number }>('SELECT x, y FROM data_tiles');
    const smallTiles = new Set(tilesForBbox(small, 13).map((t) => `${t.x}/${t.y}`));
    expect(tilesLeft.every((t) => smallTiles.has(`${t.x}/${t.y}`))).toBe(true);
    expect(await count(`SELECT COUNT(*) n FROM features WHERE key = 'tn:search'`)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM features')).toBe(2);
  });
});

describe('offline area lifecycle (useDownloads)', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  async function waitFor(pred: () => boolean, ms = 2000) {
    for (let i = 0; i < ms / 5 && !pred(); i++) await new Promise((r) => setTimeout(r, 5));
    expect(pred()).toBe(true);
  }
  beforeEach(() => {
    Object.assign(regionsStore, { regions: [], live: {} });
    (global as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({ features: [] }) }));
  });

  test('start → land data → tiles → complete, with counts recorded', async () => {
    const id = await regionsStore.start({ name: 'Deer camp', bbox: small, maxZoom: 13, basemaps: ['topo'], enabledSources: { padus: false, twra: false } });
    await waitFor(() => regionsStore.regions.find((r) => r.id === id)?.status === 'complete');
    const r = regionsStore.regions.find((x) => x.id === id)!;
    expect(r).toMatchObject({ name: 'Deer camp', maxZoom: 13, basemaps: ['topo'], progress: 1 });
    expect(r.tileCount).toBe(tileFiles().length);
    expect(r.bytes).toBe(r.tileCount * 1000);
    expect((global as any).fetch).toHaveBeenCalled(); // TN parcels were requested
    expect(regionsStore.live[id]).toBeUndefined();
  });

  test('land-data failure marks the area failed with the error', async () => {
    (global as any).fetch = vi.fn(async () => {
      throw new Error('Network request failed');
    });
    const id = await regionsStore.start({ name: 'X', bbox: small, maxZoom: 12, basemaps: ['topo'], enabledSources: { padus: false, twra: false } });
    // real retry backoff (0.8 s + 1.6 s) runs before giving up
    await waitFor(() => regionsStore.regions.find((r) => r.id === id)?.status === 'error', 8000);
    expect(regionsStore.regions[0].error).toMatch(/Network request failed/);
  }, 15000);

  test('cancel pauses; resume finishes; remove deletes tiles and the record', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    (global as any).fetch = vi.fn(async () => {
      await gate;
      return { ok: true, json: async () => ({ features: [] }) };
    });
    const id = await regionsStore.start({ name: 'Y', bbox: small, maxZoom: 12, basemaps: ['topo'], enabledSources: { padus: false, twra: false } });
    await flush();
    regionsStore.cancel(id);
    release();
    await waitFor(() => regionsStore.regions.find((r) => r.id === id)?.status === 'cancelled');

    (global as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({ features: [] }) }));
    await regionsStore.resume(id, { padus: false, twra: false });
    await waitFor(() => regionsStore.regions.find((r) => r.id === id)?.status === 'complete');
    expect(tileFiles().length).toBeGreaterThan(0);

    await regionsStore.remove(id);
    expect(regionsStore.regions).toEqual([]);
    expect(tileFiles()).toEqual([]);
  });
});
