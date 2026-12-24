/**
 * Where the map's scent cone starts (see MapPage and docs/howto/show-your-scent-cone.md).
 *
 * The selected spot wins: with a spot picked on the map (its card open), the cone is drawn downwind from that spot,
 * whatever turned the cone on (the map's Scent cone button, the Weather screen, a spot's "Show scent cone from here")
 * and it moves along when another spot is picked. With no spot selected: from the spot it was asked for, else from
 * you (the blue dot, as you walk), else from where the map center was when the cone was turned on.
 */
/** What turned the cone on: from you (the button, the Weather screen) or from a place, named if it's a spot. */
export type ScentRequest = { origin: 'user' | [number, number]; name?: string };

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
 * The wind label's second line: where the cone starts, in the same order as scentOrigin ("From: Ridge stand",
 * "From: you", "From: map center"), so a cone that starts off screen is still understood.
 */
export function scentFrom(cone: ScentRequest | null, selectedName: string | null, haveMe: boolean): string | null {
  if (!cone) return null;
  const name = (n: string) => n.trim() || 'your spot';
  if (selectedName !== null) return `From: ${name(selectedName)}`;
  if (cone.origin !== 'user') return `From: ${cone.name != null ? name(cone.name) : 'your spot'}`;
  return haveMe ? 'From: you' : 'From: map center';
}

/**
 * The weather cell a cone's wind comes from: the same tenth of a degree (about 10 km) the forecast is cached by
 * (lib/weather.ts), so the wind is looked up again only when the cone starts in another cell, not as you walk.
 */
export const windCell = (c: [number, number]) => `${c[1].toFixed(1)},${c[0].toFixed(1)}`;

/** A box on screen (pixels): the map left clear of the search bar and pills, the map buttons and the card. */
export type ScreenArea = { left: number; top: number; right: number; bottom: number };

/** Air kept between the cone and the edge of the clear map. */
const CONE_MARGIN = 10;
/** Room kept around the cone's start, so the pin there (the selected one has rings) and its name show whole. */
export const CONE_START_ROOM = 44;
/** The most the map zooms out to fit a cone (two steps: a quarter of the scale); a longer cone runs on past the edge. */
export const CONE_MAX_ZOOM_OUT = 2;

/**
 * Where to put a scent cone so it's seen whole: not off screen, not under the map buttons on the right, the search
 * bar and pills at the top, or the card at the bottom. `origin` and `pts` are the cone's start and outline on screen
 * now. Null if it's already in the clear; else the zoom change (0 or less: it never zooms in) and the screen point
 * the cone's start should move to, at least CONE_START_ROOM from the edges. A cone too long to fit even zoomed out
 * keeps its start in the clear map, at the edge it points away from, so as much of it as can be shown is.
 */
export function coneView(
  origin: [number, number],
  pts: [number, number][],
  area: ScreenArea,
  maxZoomOut = CONE_MAX_ZOOM_OUT,
): { zoomDelta: number; originAt: [number, number] } | null {
  const a = { left: area.left + CONE_MARGIN, top: area.top + CONE_MARGIN, right: area.right - CONE_MARGIN, bottom: area.bottom - CONE_MARGIN };
  const all = [origin, ...pts];
  if (all.every(([x, y]) => x >= a.left && x <= a.right && y >= a.top && y <= a.bottom)) return null;
  // the cone's extent around its start; zoomed out by s, with room for the start's pin and name (that doesn't shrink)
  const lo = [0, 1].map((i) => Math.min(0, ...all.map((p) => p[i] - origin[i])));
  const hi = [0, 1].map((i) => Math.max(0, ...all.map((p) => p[i] - origin[i])));
  const span = (axis: number, s: number): [number, number] => [Math.min(-CONE_START_ROOM, lo[axis] * s), Math.max(CONE_START_ROOM, hi[axis] * s)];
  const room = [Math.max(1, a.right - a.left), Math.max(1, a.bottom - a.top)];
  const fits = (s: number) => [0, 1].every((i) => span(i, s)[1] - span(i, s)[0] <= room[i]);
  // the least zooming out that fits it (halving the gap: a cone's span grows steadily with the scale)
  let s = 1;
  if (!fits(1)) {
    let [bad, good] = [1, 2 ** -maxZoomOut];
    for (let i = 0; i < 24; i++) {
      const mid = (bad + good) / 2;
      if (fits(mid)) good = mid;
      else bad = mid;
    }
    s = good;
  }
  const zoomDelta = Math.log2(s);
  // per axis: centered if it fits, else its start kept in at the near edge
  const place = (axis: 0 | 1, min: number, max: number) => {
    const [l, h] = span(axis, s);
    if (h - l <= max - min) return (min + max) / 2 - (l + h) / 2;
    return -l > h ? max - h : min - l;
  };
  return { zoomDelta, originAt: [place(0, a.left, a.right), place(1, a.top, a.bottom)] };
}

/** Is a point on screen inside the visible map (the clear area)? For "tap to show" on the wind label. */
export const onScreen = ([x, y]: [number, number], area: ScreenArea) => x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
