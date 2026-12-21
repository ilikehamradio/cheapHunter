/**
 * Navigate to a waypoint: live distance / bearing / ETA from your position.
 *
 * Walking and UTV/ATV guidance is straight-line ("as the crow flies") and works fully
 * offline (GPS + compass). Truck mode also hands off to the phone's map app for road directions.
 */
import { terrainTimeS, type Profile } from './elevation';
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
  /** Minutes at the mode's pace, slowed by climbs and steep ground when terrain is known. */
  etaMin: number;
  /** True when etaMin accounts for terrain. */
  terrainEta: boolean;
  arrived: boolean;
};

/** `profile`: elevation along the straight line from `me` to the target (see elevation.ts), if known. */
export function navState(me: [number, number], target: NavTarget, heading: number | null, profile?: Profile | null): NavState {
  const d = distanceM(me, target.coord);
  const b = bearingDeg(me, target.coord);
  const mode = TRAVEL_MODES[target.mode];
  // a profile only counts if it is mostly filled in and was taken along (roughly) this line
  const useTerrain =
    !!profile && profile.elev.filter((e) => e !== null).length >= profile.elev.length * 0.8 && Math.abs((profile.dist.at(-1) ?? 0) - d) < Math.max(50, d * 0.1);
  return {
    distanceM: d,
    bearing: b,
    cardinal: degToCardinal(b),
    relative: heading === null ? null : (((b - heading) % 360) + 540) % 360 - 180,
    etaMin: (useTerrain ? terrainTimeS(profile!, mode.speedMps, target.mode) : d / mode.speedMps) / 60,
    terrainEta: useTerrain,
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
  if (platform === 'web') return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=${mode === 'walk' ? 'walking' : 'driving'}`;
  const label = name.replace(/[()]/g, '').trim();
  return `geo:${lat},${lon}?q=${lat},${lon}${label ? `(${encodeURIComponent(label)})` : ''}`;
}

/**
 * Which map-app links to use: the native platform, or for the web app, 'ios' on an iPhone / iPad
 * (Safari can't open geo: links; Apple Maps links open the Maps app) and 'web' elsewhere.
 */
export function mapPlatform(native: string, userAgent = globalThis.navigator?.userAgent ?? ''): 'ios' | 'android' | 'web' {
  if (native === 'ios' || native === 'android') return native;
  // iPadOS Safari says "Macintosh"; touch support tells it apart from a real Mac
  const touchMac = /Macintosh/.test(userAgent) && (globalThis.navigator?.maxTouchPoints ?? 0) > 1;
  return /iPhone|iPad|iPod/.test(userAgent) || touchMac ? 'ios' : 'web';
}
