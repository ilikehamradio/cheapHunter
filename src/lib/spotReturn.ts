/**
 * "Back to <spot>": with a spot selected, the map moved away from it (panned, zoomed, following you) shows a button
 * that flies back to it (see MapPage and docs/howto/select-a-spot-on-the-map.md).
 */
import type { ScreenArea } from './scentCone';

/**
 * How much of the clear map's middle counts as "centered": the spot within the middle 60% (20% in from each side)
 * of the map left clear by the search bar and pills, the map buttons and the card.
 */
export const CENTER_MARGIN = 0.2;

/** Whether the spot (its point on screen, pixels in the map) is off the middle of the clear map, or off screen. */
export function spotOffCenter(p: [number, number], area: ScreenArea, margin = CENTER_MARGIN): boolean {
  const w = area.right - area.left;
  const h = area.bottom - area.top;
  if (!(w > 0 && h > 0) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return false;
  const inX = p[0] >= area.left + w * margin && p[0] <= area.right - w * margin;
  const inY = p[1] >= area.top + h * margin && p[1] <= area.bottom - h * margin;
  return !(inX && inY);
}

/** The zoom the spot used when picked from a list (lib/mapBus flyTarget), when it has no facing to fit a cone to. */
export const RETURN_ZOOM = 15;

/**
 * The zoom to fly back at: close enough to see the spot (and its facing cone, `focus`, when it has one), but a map
 * you've zoomed in closer yourself stays as close. `cap` keeps it no closer than the basemap has detail for
 * (lib/basemaps capFocusZoom).
 */
export function returnZoom(current: number, focus: number | null, cap: (zoom: number, current: number) => number): number {
  return cap(Math.max(current, focus ?? RETURN_ZOOM), current);
}

/** The button's words: "Back to Ridge stand" (a long name is cut short by the button's own width). */
export const returnLabel = (name: string) => `Back to ${name.trim() || 'your spot'}`;

// ---------- opening and closing a spot leave the map where it is ----------

/**
 * A spot was opened (picked on the map, in "Which spot?", from the Spots list or search, "Show on map", a linked
 * camera): following you ends, so the next GPS fix doesn't pull the map back to you. Not while navigating (there the
 * map keeps following you; the card doesn't show). Only My location turns following on again.
 */
export const openingEndsFollow = (id: string | null, was: string | null | undefined, navigating: boolean) =>
  !!id && id !== was && !navigating;

/**
 * The scent cone's start changed (see MapPage coneStart: `spot:<id>`, `me`, `center`, `at:<lon,lat>`): whether the
 * map glides to bring it into view. Not when a spot was closed (its ✕, Android back, a tap on the map, deleted): the
 * cone goes back to you or the map center, and the map stays exactly where it is.
 */
export const coneStartMovesMap = (key: string | null, was: string | null | undefined) =>
  !!key && !(was?.startsWith('spot:') && !key.startsWith('spot:'));
