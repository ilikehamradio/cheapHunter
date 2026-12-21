/**
 * Public-land shading without stacking.
 *
 * The same land is often in several records: PAD-US has the WMA and, say, a wild & scenic
 * river corridor; the state's own layer (e.g. TWRA) has the WMA again. Drawn one by one,
 * their translucent fills stack (three records ≈ 76 % opaque) and bury the topo map.
 *
 * So the shading is drawn from flattened areas instead: one union per land type, with
 * overlaps given to the smaller type (a river corridor inside a WMA keeps its own color),
 * so every spot is shaded exactly once. Outlines, labels and taps keep using the records.
 */
import { difference, union, type Geom } from 'polyclip-ts';

export type ShadeInput = { key: string; cls: string; geometry: GeoJSON.Geometry };

/** Too many vertices to merge comfortably on a phone: draw records as they are. */
const MAX_VERTICES = 150_000;

function toGeom(g: GeoJSON.Geometry): Geom | null {
  if (g.type === 'Polygon') return g.coordinates as Geom;
  if (g.type === 'MultiPolygon') return g.coordinates as Geom;
  return null;
}

function vertexCount(g: GeoJSON.Geometry) {
  if (g.type === 'Polygon') return g.coordinates.reduce((n, r) => n + r.length, 0);
  if (g.type === 'MultiPolygon') return g.coordinates.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
  return 0;
}

/** Rough area in square degrees (only used to order land types). */
function roughArea(mp: [number, number][][][]) {
  let a = 0;
  for (const poly of mp) {
    poly.forEach((ring, i) => {
      let s = 0;
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) s += (ring[j][0] + ring[k][0]) * (ring[j][1] - ring[k][1]);
      a += (i === 0 ? 1 : -1) * Math.abs(s / 2);
    });
  }
  return a;
}

const shade = (cls: string, coordinates: GeoJSON.Position[][][]): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'MultiPolygon', coordinates },
  properties: { kind: 'public-shade', cls },
});

let cacheKey = '';
let cacheOut: GeoJSON.Feature[] = [];

/**
 * Non-overlapping shading features (`kind: 'public-shade'`, one per land type) for these
 * public-land records. Falls back to one shading feature per record if merging fails.
 */
export function publicShade(records: ShadeInput[]): GeoJSON.Feature[] {
  const key = records.map((r) => r.key).sort().join('|');
  if (key === cacheKey) return cacheOut;
  const fallback = () => records.map((r) => ({ type: 'Feature', geometry: r.geometry, properties: { kind: 'public-shade', cls: r.cls } }) as GeoJSON.Feature);

  let out: GeoJSON.Feature[];
  const vertices = records.reduce((n, r) => n + vertexCount(r.geometry), 0);
  if (records.length < 2 || vertices > MAX_VERTICES) out = fallback();
  else {
    try {
      const byCls = new Map<string, Geom[]>();
      for (const r of records) {
        const g = toGeom(r.geometry);
        if (!g) continue;
        if (!byCls.has(r.cls)) byCls.set(r.cls, []);
        byCls.get(r.cls)!.push(g);
      }
      const merged = [...byCls].map(([cls, geoms]) => {
        const u = union(geoms[0], ...geoms.slice(1));
        return { cls, u, area: roughArea(u) };
      });
      // smaller land types first: they keep their color where they overlap bigger ones
      merged.sort((a, z) => a.area - z.area);
      out = [];
      const claimed: Geom[] = [];
      for (const m of merged) {
        const own = claimed.length ? difference(m.u, ...claimed) : m.u;
        claimed.push(m.u);
        if (own.length) out.push(shade(m.cls, own));
      }
    } catch (e) {
      console.warn('Public-land shading: merge failed, drawing records as they are', e);
      out = fallback();
    }
  }
  cacheKey = key;
  cacheOut = out;
  return out;
}

/** For tests. */
export function resetShadeCache() {
  cacheKey = '';
  cacheOut = [];
}
