/**
 * Live check of every built-in government data source: fetches one rural
 * z13 tile from each, normalizes it, and prints a sample record.
 *
 *   node --import ./scripts/dev/register.mjs scripts/dev/check-sources.ts [sourceId ...]   (or: npm run check-sources -- tx)
 */
import { BUILTIN_SOURCES } from '../../src/lib/sources';
import { normalize, queryBbox, type NormalizedFeature } from '../../src/lib/landData';
import { DATA_TILE_Z, tileToBbox, tilesForBbox } from '../../src/lib/geo';

// a rural point inside each source's coverage (lon, lat)
const SAMPLE_POINTS: Record<string, [number, number]> = {
  padus: [-110.9, 43.5],
  nc: [-79.6, 35.6],
  tx: [-98.9, 30.3],
  fl: [-82.2, 29.9],
  ar: [-92.6, 35.2],
  nj: [-74.8, 40.9],
  wi: [-89.9, 44.4],
  mt: [-111.1, 45.7],
  vt: [-72.6, 44.3],
  tn: [-85.36, 35.918],
  twra: [-84.85, 36.05],
  wv: [-80.58, 38.63],
  ms: [-89.6, 32.3],
  co: [-104.6, 38.3],
  ct: [-72.7, 41.8],
  ma: [-72.2, 42.4],
};

const only = process.argv.slice(2);
let failures = 0;

for (const src of BUILTIN_SOURCES) {
  if (only.length && !only.includes(src.id)) continue;
  const pt = SAMPLE_POINTS[src.id];
  if (!pt) continue;
  const t = tilesForBbox([pt[0], pt[1], pt[0], pt[1]], DATA_TILE_Z)[0];
  const started = Date.now();
  try {
    const raw = await queryBbox(src, tileToBbox(t.x, t.y, t.z));
    const feats = raw.map((f) => normalize(src, f)).filter((f): f is NormalizedFeature => !!f);
    const ex = feats.find((f) => f.owner && (f.mail || f.kind === 'public')) ?? feats[0];
    const kb = Math.round(JSON.stringify(feats.map((f) => f.geom)).length / 1024);
    console.log(
      `${src.id.padEnd(6)} ${String(feats.length).padStart(5)} features  ${((Date.now() - started) / 1000).toFixed(1)}s  ${kb} KB geometry`,
      `\n       ${ex?.owner || '(no owner)'} | ${ex?.mail || ex?.unitName || '(no address)'} | ${ex?.acres?.toFixed(1)} ac | ${ex?.county}`,
    );
    if (!feats.length) failures++;
  } catch (e: any) {
    failures++;
    console.log(`${src.id.padEnd(6)} ERROR ${e?.message ?? e}`);
  }
}

process.exitCode = failures ? 1 : 0;
