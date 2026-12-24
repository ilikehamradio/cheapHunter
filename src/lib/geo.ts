import { forward as toMgrs } from 'mgrs';
import type { Bbox } from './sources';

/** Zoom level of the grid used to fetch/cache vector land data. */
export const DATA_TILE_Z = 13;

export function lonToTileX(lon: number, z: number) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

export function latToTileY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

export function tileToBbox(x: number, y: number, z: number): Bbox {
  const n = 2 ** z;
  const lon = (tx: number) => (tx / n) * 360 - 180;
  const lat = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

/** Enumerate all tiles at zoom z covering bbox. */
export function tilesForBbox(b: Bbox, z: number): { x: number; y: number; z: number }[] {
  const clampLat = (v: number) => Math.max(-85.05, Math.min(85.05, v));
  const x0 = lonToTileX(b[0], z);
  const x1 = lonToTileX(b[2], z);
  const y0 = latToTileY(clampLat(b[3]), z);
  const y1 = latToTileY(clampLat(b[1]), z);
  const out: { x: number; y: number; z: number }[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ x, y, z });
  return out;
}

export function countTiles(b: Bbox, minZ: number, maxZ: number) {
  let n = 0;
  for (let z = minZ; z <= maxZ; z++) {
    const x0 = lonToTileX(b[0], z);
    const x1 = lonToTileX(b[2], z);
    const y0 = latToTileY(b[3], z);
    const y1 = latToTileY(b[1], z);
    n += (x1 - x0 + 1) * (y1 - y0 + 1);
  }
  return n;
}

export function bboxOfGeometry(g: GeoJSON.Geometry): Bbox {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const visit = (c: any) => {
    if (typeof c[0] === 'number') {
      if (c[0] < w) w = c[0];
      if (c[0] > e) e = c[0];
      if (c[1] < s) s = c[1];
      if (c[1] > n) n = c[1];
    } else c.forEach(visit);
  };
  if (g.type === 'GeometryCollection') g.geometries.forEach((gg) => visit((gg as any).coordinates));
  else visit((g as any).coordinates);
  return [w, s, e, n];
}

export function bboxArea(b: Bbox) {
  // approx km² for display
  const midLat = ((b[1] + b[3]) / 2) * (Math.PI / 180);
  const w = (b[2] - b[0]) * 111.32 * Math.cos(midLat);
  const h = (b[3] - b[1]) * 110.57;
  return Math.abs(w * h);
}

/** Haversine distance in meters. */
export function distanceM(a: [number, number], b: [number, number]) {
  const R = 6371008.8;
  const toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR;
  const dLon = (b[0] - a[0]) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearingDeg(a: [number, number], b: [number, number]) {
  const toR = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * toR) * Math.cos(b[1] * toR);
  const x =
    Math.cos(a[1] * toR) * Math.sin(b[1] * toR) -
    Math.sin(a[1] * toR) * Math.cos(b[1] * toR) * Math.cos((b[0] - a[0]) * toR);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Destination point given distance (m) and bearing (deg). */
export function destination(p: [number, number], distM: number, brgDeg: number): [number, number] {
  const R = 6371008.8;
  const toR = Math.PI / 180;
  const d = distM / R;
  const b = brgDeg * toR;
  const lat1 = p[1] * toR;
  const lon1 = p[0] * toR;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = lon1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [((lon2 / toR + 540) % 360) - 180, lat2 / toR];
}

/** Polygon approximating a circle of `radiusM` meters around a point (e.g. GPS accuracy). */
export function circlePolygon(center: [number, number], radiusM: number, steps = 48): GeoJSON.Polygon {
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) ring.push(destination(center, radiusM, (i * 360) / steps));
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
}

/** Geodesic polygon area in m² (spherical excess approximation). */
export function polygonAreaM2(ring: [number, number][]) {
  if (ring.length < 3) return 0;
  const R = 6371008.8;
  const toR = Math.PI / 180;
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    total += (x2 - x1) * toR * (2 + Math.sin(y1 * toR) + Math.sin(y2 * toR));
  }
  return Math.abs((total * R * R) / 2);
}

function pointInRing(pt: [number, number], ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True if [lon, lat] falls inside a Polygon/MultiPolygon (holes respected). */
export function pointInGeometry(pt: [number, number], g: GeoJSON.Geometry): boolean {
  const polys: number[][][][] = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((poly) => pointInRing(pt, poly[0]) && !poly.slice(1).some((hole) => pointInRing(pt, hole)));
}

export function geometryAcres(g: GeoJSON.Geometry): number {
  const polys: [number, number][][][] =
    g.type === 'Polygon' ? [g.coordinates as any] : g.type === 'MultiPolygon' ? (g.coordinates as any) : [];
  let m2 = 0;
  for (const p of polys) {
    m2 += polygonAreaM2(p[0]);
    for (let i = 1; i < p.length; i++) m2 -= polygonAreaM2(p[i]);
  }
  return m2 / 4046.8564224;
}

// ---------- formatting ----------

export type CoordFormat = 'dd' | 'dms' | 'mgrs';
export type Units = 'imperial' | 'metric';

export function formatCoord(lon: number, lat: number, fmt: CoordFormat): string {
  if (fmt === 'mgrs') {
    try {
      return toMgrs([lon, lat], 5).replace(/^(\d+[A-Z])([A-Z]{2})(\d{5})(\d{5})$/, '$1 $2 $3 $4');
    } catch {
      return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }
  }
  if (fmt === 'dms') {
    const dms = (v: number, pos: string, neg: string) => {
      // round once, in tenths of a second, so 33.3 is 33°18'0.0" and never 33°17'60.0"
      const t = Math.round(Math.abs(v) * 36000);
      const d = Math.floor(t / 36000);
      const m = Math.floor((t % 36000) / 600);
      const s = ((t % 600) / 10).toFixed(1);
      return `${d}°${m}'${s}"${v >= 0 ? pos : neg}`;
    };
    return `${dms(lat, 'N', 'S')} ${dms(lon, 'E', 'W')}`;
  }
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

export function formatDistance(m: number, units: Units) {
  if (units === 'metric') return m < 1000 ? `${m.toFixed(0)} m` : `${(m / 1000).toFixed(2)} km`;
  const ft = m * 3.28084;
  return ft < 1320 ? `${ft.toFixed(0)} ft` : `${(m / 1609.344).toFixed(2)} mi`;
}

export function formatYards(m: number) {
  return `${(m * 1.09361).toFixed(0)} yd`;
}

export function formatArea(m2: number, units: Units) {
  if (units === 'metric') return m2 < 1e6 ? `${(m2 / 10000).toFixed(2)} ha` : `${(m2 / 1e6).toFixed(2)} km²`;
  return formatAcres(m2 / 4046.8564224);
}

/**
 * Acres as a hunter reads them: 2 decimals under 10, 1 under 100, then whole acres with thousands separators
 * ("2,659,003 acres", not "2659003.00"). `long`: "acres" instead of "ac".
 */
export function formatAcres(acres: number, long = false): string {
  const n = acres < 10 ? acres.toFixed(2) : acres < 100 ? acres.toFixed(1) : Math.round(acres).toLocaleString('en-US');
  return `${n} ${long ? 'acres' : 'ac'}`;
}

/** Parse "lat, lon", "lat lon" or DMS-ish text. Returns [lon, lat] or null. */
export function parseCoordinates(text: string): [number, number] | null {
  const t = text.trim();
  const dd = t.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (dd) {
    const lat = parseFloat(dd[1]);
    const lon = parseFloat(dd[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return [lon, lat];
  }
  const dms = [...t.matchAll(/(\d+)[°\s]+(\d+)['\s]+(\d+(?:\.\d+)?)"?\s*([NSEW])/gi)];
  if (dms.length === 2) {
    const val = (m: RegExpMatchArray) => {
      const v = +m[1] + +m[2] / 60 + +m[3] / 3600;
      return /[SW]/i.test(m[4]) ? -v : v;
    };
    const a = dms.find((m) => /[NS]/i.test(m[4]));
    const b = dms.find((m) => /[EW]/i.test(m[4]));
    if (a && b) return [val(b), val(a)];
  }
  return null;
}

export const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function cardinalToDeg(c: string): number | null {
  const i = CARDINALS.indexOf(c.trim().toUpperCase());
  return i < 0 ? null : i * 22.5;
}

export function degToCardinal(d: number) {
  return CARDINALS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
}
