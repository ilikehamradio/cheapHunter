/**
 * The map's two direction choices, on the compass under the round map buttons: "North up" (north at the top) or
 * "Turns with me" (while the map follows you, it turns so the way you face is at the top). The My location button
 * only centers on you and follows; it never turns the map.
 */

/** True when the map is turned away from north by more than half a degree (by hand, or while it turns with you). */
export function isTurned(bearing: number): boolean {
  return Math.abs((((bearing % 360) + 540) % 360) - 180) > 0.5;
}

/** What the compass says under it, and to screen readers (starting with the words shown, for voice control). `turns` = the saved choice; `turned` = isTurned(now). */
export function compassText(turns: boolean, turned: boolean): { label: string; aria: string } {
  if (turns) return { label: 'Turns with me', aria: 'Turns with me: the map turns with you. Tap for north up.' };
  if (turned) return { label: 'Set north up', aria: 'Set north up: the map is turned. Tap for north up.' };
  return { label: 'North up', aria: 'North up: the map is north up. Tap to have it turn with you.' };
}
