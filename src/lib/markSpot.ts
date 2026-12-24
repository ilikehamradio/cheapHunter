/**
 * "Mark spot" on the map: where should the new spot go?
 *
 * - Following you with a GPS fix (the map is on you): no question, the spot goes where you stand.
 * - Otherwise a short sheet asks: "Where I'm standing" (your blue dot, and how close the GPS is) or "At the + on the
 *   map" (move the map so the + sits on the ridge, the tree, the crossing). One gray line says press-and-hold on the
 *   map works too, so the shortcut is no secret.
 */
export type MarkWhere = 'me' | 'center';

export type MarkSpotState = {
  /** The map follows you (My location is green). */
  following: boolean;
  /** There's a GPS fix. */
  haveFix: boolean;
  /** How close the fix is, in the user's units ("16 ft"), or null when the phone didn't say. */
  within: string | null;
  /** Location refused for the app. */
  denied: boolean;
};

export const MARK_HEADER = 'Where should the spot go?';
export const MARK_TIP = 'Tip: you can also press and hold anywhere on the map.';

/** null: no question (mark where you stand); else the sheet's rows. */
export function markSpotSheet(s: MarkSpotState): { header: string; subHeader: string; options: { text: string; sub: string; value: MarkWhere; icon: string }[] } | null {
  if (s.following && s.haveFix) return null;
  const meSub = s.haveFix
    ? s.within ? `The blue dot · within ${s.within}` : 'The blue dot'
    : s.denied ? 'Location is off for Cheap Hunter' : 'Waiting for a GPS fix';
  return {
    header: MARK_HEADER,
    subHeader: MARK_TIP,
    options: [
      { text: "Where I'm standing", sub: meSub, value: 'me', icon: 'crosshairs-gps' },
      { text: 'At the + on the map', sub: 'Move the map so the + is on the place', value: 'center', icon: 'plus' },
    ],
  };
}
