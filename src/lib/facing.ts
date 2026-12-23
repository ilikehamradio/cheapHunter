/**
 * Which way a spot faces (a trail camera's lens, a stand's or blind's shooting lane): whole degrees clockwise from
 * true north, the north of the map, 0-359. Null: not set.
 *
 * True north, not magnetic: a compass points to magnetic north, which is off from map north by the local
 * declination (several degrees in much of the US, more than 10 in parts of the West). The wording says so.
 */
import { degToCardinal } from './geo';

/** Directional spot types: the editor shows the facing dial open for these. Any spot may have a facing. */
export const FACING_TYPES = ['camera', 'stand', 'blind'];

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
