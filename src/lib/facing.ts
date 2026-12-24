/**
 * Which way a spot faces (a trail camera's lens, a stand's or blind's shooting lane): whole degrees clockwise from
 * true north, the north of the map, 0-359. Null: not set.
 *
 * True north, not magnetic: a compass points to magnetic north, which is off from map north by the local
 * declination (several degrees in much of the US, more than 10 in parts of the West). The wording says so.
 */
import { degToCardinal, destination } from './geo';

export const FACING_PRESETS: { label: string; deg: number }[] = [
  { label: 'N', deg: 0 },
  { label: 'NE', deg: 45 },
  { label: 'E', deg: 90 },
  { label: 'SE', deg: 135 },
  { label: 'S', deg: 180 },
  { label: 'SW', deg: 225 },
  { label: 'W', deg: 270 },
  { label: 'NW', deg: 315 },
];

/** The spot page's eight direction buttons, in compass order round a 3 × 3 grid (row by row; the middle is the question). */
export const FACING_ROSE: ({ label: string; short: string; deg: number } | null)[] = [
  { label: 'Northwest', short: 'NW', deg: 315 },
  { label: 'North', short: 'N', deg: 0 },
  { label: 'Northeast', short: 'NE', deg: 45 },
  { label: 'West', short: 'W', deg: 270 },
  null,
  { label: 'East', short: 'E', deg: 90 },
  { label: 'Southwest', short: 'SW', deg: 225 },
  { label: 'South', short: 'S', deg: 180 },
  { label: 'Southeast', short: 'SE', deg: 135 },
];

const WORDS: Record<string, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };
/** A facing in compass words, to the nearest of 16 points: "Northwest", "West-northwest"; "" when not set. */
export function facingWords(deg: number | null | undefined): string {
  const d = normalizeFacing(deg);
  if (d === null) return '';
  const c = degToCardinal(d);
  // N, NE, NNE: a three-letter point is the main wind, a hyphen, then the two-letter one
  const two = (s: string) => s.split('').map((x) => WORDS[x]).join('');
  const w = c.length === 3 ? `${WORDS[c[0]]}-${two(c.slice(1))}` : two(c);
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** Under "Point my phone that way": the phone's compass reads magnetic north, not map north. */
export const COMPASS_NOTE = 'A phone compass reads magnetic north, a few degrees off map north in much of the US.';

/** The wording under the dial (true north, not a compass reading). */
export const FACING_HELP =
  'Degrees from true north (map north), clockwise. A compass shows magnetic north, which can be several degrees off from map north where you are.';

/** A stored or typed facing as whole degrees 0-359 (360 is 0, -90 is 270), or null when it isn't a number. */
export function normalizeFacing(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(/°/g, ''));
  if (!Number.isFinite(n)) return null;
  return ((Math.round(n) % 360) + 360) % 360;
}

/** "NE · 45°", or "" when not set. */
export function facingLabel(deg: number | null | undefined): string {
  const d = normalizeFacing(deg);
  return d === null ? '' : `${degToCardinal(d)} · ${d}°`;
}

/** The angle (clockwise from up, degrees) of a point relative to a center, for dragging the dial's arrow. */
export function angleFrom(cx: number, cy: number, x: number, y: number): number {
  return normalizeFacing((Math.atan2(x - cx, cy - y) * 180) / Math.PI)!;
}

// ---------------------------------------------------------------- field of view

/**
 * How wide a spot sees, in whole degrees 1-360 (360: all round). Stored per spot (null: the type's default below).
 * - Trail cameras: about 50°. Most trail-camera lenses cover roughly 40-60° across (wide-angle models more); 50 is a
 *   middle value. Set the camera's own figure from its manual if you know it.
 * - Stands and blinds: about 100°, a comfortable shooting arc without turning round.
 * - Anything else: 60°.
 */
export const DEFAULT_FOV: Record<string, number> = { camera: 50, stand: 100, blind: 100 };
export const OTHER_FOV = 60;
export const defaultFov = (icon: string) => DEFAULT_FOV[icon] ?? OTHER_FOV;

/** A stored or typed field of view as whole degrees 1-360, or null (not a number, or out of range). */
export function normalizeFov(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(/°/g, ''));
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= 1 && r <= 360 ? r : null;
}

/** The field of view drawn: the spot's own, else its type's default. */
export const effectiveFov = (icon: string, fov: number | null | undefined) => normalizeFov(fov) ?? defaultFov(icon);

/**
 * How far the cone reaches on the ground, in meters: about what a trail camera's flash and trigger cover (30 m), a
 * stand's or blind's shooting range (100 m), 60 m for anything else. Drawn at map scale.
 */
export const CONE_LENGTH_M: Record<string, number> = { camera: 30, stand: 100, blind: 100 };
export const coneLength = (icon: string) => CONE_LENGTH_M[icon] ?? 60;

/**
 * The field-of-view cone for a spot as map features: a sector `fov` degrees wide centered on `facing`, reaching
 * `lengthM`, and the center line along the facing (kind 'cone' and 'axis', with the color). None when not set.
 */
export function facingCone(
  s: { lon: number; lat: number; facing: number | null | undefined; fov?: number | null; icon: string; color?: string },
  lengthM = coneLength(s.icon),
): GeoJSON.Feature[] {
  const facing = normalizeFacing(s.facing);
  if (facing === null) return [];
  const fov = effectiveFov(s.icon, s.fov);
  const c: [number, number] = [s.lon, s.lat];
  const steps = Math.max(4, Math.ceil(fov / 5));
  const arc: [number, number][] = [];
  for (let i = 0; i <= steps; i++) arc.push(destination(c, lengthM, facing - fov / 2 + (fov * i) / steps));
  const ring = fov >= 360 ? [...arc.slice(0, -1), arc[0]] : [c, ...arc, c];
  const props = { color: s.color ?? '#37474f', facing, fov };
  return [
    { type: 'Feature', properties: { ...props, kind: 'cone' }, geometry: { type: 'Polygon', coordinates: [ring] } },
    { type: 'Feature', properties: { ...props, kind: 'axis' }, geometry: { type: 'LineString', coordinates: [c, destination(c, lengthM, facing)] } },
  ];
}

/** "NE · 45° · 50° view", for the share sheet and labels; "" when not set. */
export function facingSummary(icon: string, facing: number | null | undefined, fov: number | null | undefined): string {
  const f = facingLabel(facing);
  return f ? `${f} · ${effectiveFov(icon, fov)}° view` : '';
}

/**
 * Map zoom for the editor's small preview: the cone reaches about `px` screen pixels, but never past `maxZoom`
 * (the basemap's sharpest zoom), so the tiles stay crisp. Past that, the cone just draws smaller.
 */
export function previewZoom(lengthM: number, lat: number, maxZoom: number, px = 70): number {
  const mPerPx = lengthM / px;
  return Math.min(maxZoom, Math.log2((78271.517 * Math.cos((lat * Math.PI) / 180)) / mPerPx));
}

/**
 * Cone length for the editor's preview: the real ground length, but never shorter on screen than `minPx` at the
 * preview's zoom, so a short camera cone stays visible past the spot dot when the zoom is capped for sharp tiles.
 */
export function previewConeLength(lengthM: number, lat: number, zoom: number, minPx = 45): number {
  const mPerPx = (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  return Math.max(lengthM, minPx * mPerPx);
}

/**
 * The least map zoom at which a selected spot's cone reaches `px` screen pixels past its pin (capped at `maxZoom`), so
 * a short camera cone isn't hidden under the highlighted marker. Null: the spot has no facing (any zoom will do).
 */
export function focusZoom(s: { icon: string; lat: number; facing: number | null | undefined }, px = 110, maxZoom = 19): number | null {
  return normalizeFacing(s.facing) === null ? null : previewZoom(coneLength(s.icon), s.lat, maxZoom, px);
}
