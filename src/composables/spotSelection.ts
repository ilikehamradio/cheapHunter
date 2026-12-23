/**
 * The spot selected on the map (mapBus.selectedSpot): what a tap on a spot's marker does, and Android back.
 *
 * - "Show on map" (Spots list, spot page) flies there with the spot selected; a tap on a marker selects that spot (with
 *   other markers stacked under the tap, a "Which spot?" chooser asks which first). Edit is the card's Edit button.
 *   Picking another spot switches the selection.
 * - While selected: only its field-of-view cone is drawn, its marker is highlighted, its card shows above the toolbar.
 * - The card's close button, Android back, or a tap on empty map (which then opens no parcel) unselects it.
 */
import { useBackButton } from '@ionic/vue';
import type { Ref } from 'vue';
import { mapBus } from '../lib/mapBus';

/** Above the router's back (0), below the photo viewer's (200), which closes first when it's open. */
export const SPOT_BACK_PRIORITY = 150;

/** A tap on a spot's marker (browse mode): select it (the selected one again: nothing changes). Edit is on its card. */
export function tapSpot(id: string) {
  if (mapBus.selectedSpot !== id) mapBus.selectSpot(id);
}

/**
 * A tap on the map itself (not a marker or a card) in browse mode: with the chooser open or a spot selected, it closes
 * them (like Cancel or ✕) and does nothing else (no parcel opens). Returns true when it was used up that way.
 */
export function mapTapClosesSpot(choosing?: { value: unknown[] | null }): boolean {
  if (choosing?.value) {
    choosing.value = null;
    return true;
  }
  if (mapBus.selectedSpot) {
    mapBus.selectSpot(null);
    return true;
  }
  return false;
}

/**
 * Android back while the map is showing: closes the "Which spot?" chooser if it's open, else unselects the spot;
 * with neither, the next handler (the usual back).
 */
export function spotBackHandler(mapShowing: () => boolean, choosing?: Ref<unknown[] | null>) {
  return (next: () => void) => {
    if (mapShowing() && choosing?.value) choosing.value = null;
    else if (mapShowing() && mapBus.selectedSpot) mapBus.selectSpot(null);
    else next();
  };
}

export function useSpotBack(mapShowing: () => boolean, choosing?: Ref<unknown[] | null>) {
  return useBackButton(SPOT_BACK_PRIORITY, spotBackHandler(mapShowing, choosing));
}

/** Markers closer than this on screen (pixels, centre to centre) overlap: the pins are 30 px across. */
export const STACK_PX = 26;

/**
 * The spots whose markers sit under a tap on `tapped`'s marker (within STACK_PX of it on screen), the tapped one first,
 * then nearest first. One entry: no others there.
 */
export function stackedSpots<T extends { id: string; lon: number; lat: number }>(
  tapped: T,
  spots: T[],
  project: (c: [number, number]) => [number, number],
  px = STACK_PX,
): T[] {
  const [x0, y0] = project([tapped.lon, tapped.lat]);
  const near = spots
    .filter((s) => s.id !== tapped.id)
    .map((s) => {
      const [x, y] = project([s.lon, s.lat]);
      return { s, d: Math.hypot(x - x0, y - y0) };
    })
    .filter((n) => n.d < px)
    .sort((a, b) => a.d - b.d)
    .map((n) => n.s);
  return [tapped, ...near];
}

/**
 * A tap on a group badge (spots stacked on screen, see map/stacking.ts), browse mode: "Which spot?" lists them. The
 * selection (if any) stays until one is picked; Cancel, Android back or a tap on empty map close the chooser.
 */
export function tapGroup<T>(members: T[], choosing: Ref<T[] | null>) {
  choosing.value = [...members];
}
