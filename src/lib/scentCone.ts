/**
 * Where the map's scent cone starts (see MapPage and docs/howto/show-your-scent-cone.md).
 *
 * The selected spot wins: with a spot picked on the map (its card open), the cone is drawn downwind from that spot,
 * whatever turned the cone on (the map's Scent cone button, the Weather screen, a spot's "Show scent cone from here")
 * and it moves along when another spot is picked. With no spot selected: from the spot it was asked for, else from
 * you (the blue dot, as you walk), else from where the map center was when the cone was turned on.
 */
export type ScentRequest = { origin: 'user' | [number, number] };

export function scentOrigin(
  cone: ScentRequest | null,
  selectedSpot: [number, number] | null,
  me: [number, number] | null,
  centerAtStart: [number, number] | null,
): [number, number] | null {
  if (!cone) return null;
  if (selectedSpot) return selectedSpot;
  if (cone.origin !== 'user') return cone.origin;
  return me ?? centerAtStart;
}

/**
 * The weather cell a cone's wind comes from: the same tenth of a degree (about 10 km) the forecast is cached by
 * (lib/weather.ts), so the wind is looked up again only when the cone starts in another cell, not as you walk.
 */
export const windCell = (c: [number, number]) => `${c[1].toFixed(1)},${c[0].toFixed(1)}`;
