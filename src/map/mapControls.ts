/**
 * MapLibre's own controls in the bottom corners (the scale bar, and the map credits behind the ⓘ, which the basemap's
 * terms require to stay reachable): they sit just above whatever panel is at the bottom of the screen (the toolbar,
 * the measure panel, the navigation controls), so nothing shows through behind a panel and the ⓘ can always be tapped.
 * A spot or parcel card doesn't move them: they stay at the toolbar, and show again when the card closes.
 */

/** Air between the panel's top and the controls (pixels). */
export const CONTROLS_GAP = 6;

/**
 * How far up from the map's bottom edge the corner controls go (pixels): above the highest panel at the bottom
 * (`tops`: each panel's top, in the same pixels as `bottom`, the map's bottom edge; cards left out), or `fallback`
 * when there's none.
 */
export function controlsBottom(bottom: number, tops: number[], fallback: number): number {
  const live = tops.filter((t) => Number.isFinite(t) && t < bottom);
  if (!live.length) return fallback;
  return Math.round(bottom - Math.min(...live) + CONTROLS_GAP);
}
