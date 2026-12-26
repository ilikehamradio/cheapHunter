/**
 * Where the Weather screen gets its weather for (src/views/ConditionsPage.vue): the map center once the map has run;
 * before that (the app reopened on Weather, or a link straight to it) the last map place saved on the phone, else
 * the GPS fix. Never the built-in starting view in the middle of the country while there's anything better.
 */
export type WeatherPlace = { coord: [number, number]; at: 'map' | 'gps' };

/** The map's built-in starting view (settings.lastCenter before the map has ever moved, mapBus.center before it runs). */
export const DEFAULT_CENTER: [number, number] = [-98.5, 39.5];
const isDefault = (c: [number, number]) => c[0] === DEFAULT_CENTER[0] && c[1] === DEFAULT_CENTER[1];

export function weatherPlace(
  map: { center: [number, number]; bounds: unknown },
  lastCenter: [number, number] | undefined,
  gps: [number, number] | null | undefined,
): WeatherPlace {
  if (map.bounds) return { coord: map.center, at: 'map' }; // the map has run: what it shows
  if (lastCenter && !isDefault(lastCenter)) return { coord: lastCenter, at: 'map' };
  if (gps) return { coord: gps, at: 'gps' };
  return { coord: lastCenter ?? DEFAULT_CENTER, at: 'map' };
}

/**
 * The map center for screens away from the map (Spots' distances and Add spot): what the map shows once it has run;
 * before that (the web app reloaded on Spots, a link straight to it) the last map place saved on the phone, never the
 * built-in starting view in the middle of the country while a saved place exists.
 */
export function mapCenterNow(map: { center: [number, number]; bounds: unknown }, lastCenter: [number, number] | undefined): [number, number] {
  if (map.bounds) return map.center;
  return lastCenter && !isDefault(lastCenter) ? lastCenter : map.center;
}

/** "Weather at the map center · 36.08, -84.86" (or "at your location"). */
export function weatherPlaceLabel(p: WeatherPlace): string {
  const [lon, lat] = p.coord;
  return `Weather ${p.at === 'gps' ? 'at your location' : 'at the map center'} · ${lat.toFixed(2)}, ${lon.toFixed(2)}`;
}
