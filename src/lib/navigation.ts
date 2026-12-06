/**
 * Navigate to a waypoint: live distance / bearing / ETA from your position.
 *
 * Walking and UTV/ATV guidance is straight-line ("as the crow flies") and works fully
 * offline (GPS + compass). Truck mode also hands off to the phone's map app for road directions.
 */
import { bearingDeg, degToCardinal, distanceM } from './geo';

export type TravelMode = 'walk' | 'utv' | 'truck';

export type NavTarget = {
  id: string;
  name: string;
  coord: [number, number];
  mode: TravelMode;
};

export const TRAVEL_MODES: Record<TravelMode, { label: string; icon: string; speedMps: number; arriveM: number; zoom: number }> = {
  walk: { label: 'Walking', icon: 'walk', speedMps: 1.2, arriveM: 14, zoom: 17 },
  utv: { label: 'UTV / ATV', icon: 'atv', speedMps: 4.5, arriveM: 32, zoom: 15.5 },
  truck: { label: 'Truck', icon: 'truck', speedMps: 11, arriveM: 70, zoom: 14 },
};

export type NavState = {
  distanceM: number;
  /** Compass bearing from you to the target, degrees. */
  bearing: number;
  cardinal: string;
  /** Where to turn relative to the way the phone faces (0 = straight ahead), or null without a compass. */
  relative: number | null;
  etaMin: number;
  arrived: boolean;
};

export function navState(me: [number, number], target: NavTarget, heading: number | null): NavState {
  const d = distanceM(me, target.coord);
  const b = bearingDeg(me, target.coord);
  const mode = TRAVEL_MODES[target.mode];
  return {
    distanceM: d,
    bearing: b,
    cardinal: degToCardinal(b),
    relative: heading === null ? null : (((b - heading) % 360) + 540) % 360 - 180,
    etaMin: d / mode.speedMps / 60,
    arrived: d <= mode.arriveM,
  };
}

export function formatEta(min: number): string {
  if (min < 1) return '<1 min';
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${Math.round(min - h * 60)} min`;
}

/** Turn hint like "Ahead", "Slight right", "Turn around". */
export function turnHint(relative: number | null): string | null {
  if (relative === null) return null;
  const a = Math.abs(relative);
  if (a <= 15) return 'Ahead';
  const side = relative > 0 ? 'right' : 'left';
  if (a <= 45) return `Slight ${side}`;
  if (a <= 135) return `Turn ${side}`;
  return 'Turn around';
}

/**
 * Hand off to the phone's own map app for road directions.
 * Android: a standard geo: link, so the user's DEFAULT map app opens (Google Maps, Waze,
 * Organic Maps, OsmAnd, …) or Android asks which one to use.
 * iOS: there's no default-map setting, so Apple Maps directions.
 */
export function externalMapUrl(coord: [number, number], name: string, mode: TravelMode, platform: string): string {
  const lat = coord[1].toFixed(6);
  const lon = coord[0].toFixed(6);
  if (platform === 'ios') return `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=${mode === 'walk' ? 'w' : 'd'}`;
  const label = name.replace(/[()]/g, '').trim();
  return `geo:${lat},${lon}?q=${lat},${lon}${label ? `(${encodeURIComponent(label)})` : ''}`;
}
