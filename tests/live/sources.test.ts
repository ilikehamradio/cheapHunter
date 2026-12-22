/**
 * Runs with vitest.live.config.ts (node environment, 120 s timeout).
 *
 * Contract tests against the real government services. Skipped unless LIVE=1
 * (npm run test:live) — they need the network and the services can be slow.
 * They catch a state renaming a field, moving a layer, or turning off query.
 */
vi.mock('../../src/lib/db', () => ({ getDb: async () => ({}), listCustomSources: async () => [] }));

import { normalize, queryBbox } from '../../src/lib/landData';
import { tileToBbox, tilesForBbox, DATA_TILE_Z } from '../../src/lib/geo';
import { BUILTIN_SOURCES, outFieldsFor } from '../../src/lib/sources';
import { decodeGrid, gridSize, gridUrl } from '../../src/lib/elevation';

const LIVE = process.env.LIVE === '1';
const d = LIVE ? describe : describe.skip;

/** A rural point inside each source's coverage. */
export const SAMPLE_POINTS: Record<string, [number, number]> = {
  padus: [-110.9, 43.5],
  nc: [-79.6, 35.6],
  tx: [-98.9, 30.3],
  fl: [-82.2, 29.9],
  ar: [-92.6, 35.2],
  nj: [-74.8, 40.9],
  wi: [-89.9, 44.4],
  mt: [-111.1, 45.7],
  vt: [-72.6, 44.3],
  tn: [-88.8, 35.3],
  twra: [-88.8, 35.4],
  wv: [-80.58, 38.63],
  ms: [-89.6, 32.3],
  co: [-104.6, 38.3],
  ct: [-72.7, 41.8],
  ma: [-72.2, 42.4],
  ny: [-75.2, 42.6],
  oh: [-82.5, 40.0],
  mn: [-94.3, 46.0],
  id: [-116.1, 44.53],
  md: [-77.4, 39.5],
  va: [-79.0, 37.5],
  de: [-75.5, 39.0],
  in: [-86.5, 39.5],
  nd: [-100.5, 47.5],
  nh: [-71.6, 43.5],
  wa: [-120.5, 47.3],
  hi: [-155.5, 19.6],
  me: [-69.8, 44.3],
};

d.each(BUILTIN_SOURCES.map((s) => [s.id, s] as const))('%s (live)', (id, src) => {
  test('has a sample point', () => {
    expect(SAMPLE_POINTS[id]).toBeDefined();
  });

  test('layer is reachable, polygon, and has every mapped field', async () => {
    const res = await fetch(`${src.url}?f=json`, { headers: { 'User-Agent': 'CheapHunter/1.2 (tests; https://github.com/ilikehamradio/CheapHunter)' } });
    const info = await res.json();
    expect(info.error).toBeUndefined();
    expect(info.geometryType).toBe('esriGeometryPolygon');
    const names = new Set<string>((info.fields ?? []).flatMap((f: any) => [f.name, f.alias]).map((n: string) => n?.toUpperCase()));
    const missing = outFieldsFor(src).filter((f) => !names.has(f.toUpperCase()));
    expect(missing).toEqual([]);
  });

  test('returns normalized features at the sample point, with no owner data', async () => {
    const [lon, lat] = SAMPLE_POINTS[id];
    const t = tilesForBbox([lon, lat, lon, lat], DATA_TILE_Z)[0];
    const raw = await queryBbox(src, tileToBbox(t.x, t.y, t.z));
    const feats = raw.map((f) => normalize(src, f)).filter(Boolean);
    expect(feats.length).toBeGreaterThan(0);
    if (src.kind === 'parcel') {
      for (const f of feats) {
        expect(f).toMatchObject({ owner: '', owner2: '', mail: '', site: '', value: null, legal: '' });
        expect(Object.keys(f!.attrs).every((k) => k === src.recordLinkField)).toBe(true);
      }
      if (src.fields.parcelId && !src.withheld) expect(feats.filter((f) => f!.parcelNo).length / feats.length).toBeGreaterThan(0.5);
    }
  });
});

d('USGS 3DEP elevation', () => {
  test('exports a raw float32 grid with plausible elevations (Chickasaw State Forest, West Tennessee)', async () => {
    const bbox: [number, number, number, number] = [-88.8, 35.4, -88.74, 35.44];
    const { w, h } = gridSize(bbox);
    const res = await fetch(gridUrl(bbox, w, h));
    expect(res.ok).toBe(true);
    const grid = decodeGrid(await res.arrayBuffer(), w, h);
    const vals = [...grid].filter(Number.isFinite);
    expect(vals.length).toBe(w * h);
    // West Tennessee hills: roughly 130–200 m
    expect(Math.min(...vals)).toBeGreaterThan(100);
    expect(Math.max(...vals)).toBeLessThan(250);
  });
});
