/**
 * The round map buttons on the right (Layers, My location, Mark spot, Scent cone, the compass) on short phones: a card
 * (a spot, a parcel, "Which spot?") or the measure panel at the bottom never covers one. The buttons that don't fit
 * above it step behind a "Map tools" button, which lists them; the card's height is capped so at least Layers and Map tools fit.
 */

/** One round button with its label under it (46 + 2 + 14 px), and the 6 px gap to the next. */
export const FAB_SLOT_PX = 68;
const FAB_GAP_PX = 6;
/** Space kept between the last button and the card's top. */
export const FAB_CLEAR_PX = 8;
/** Buttons kept beside an open card when the screen is short: the first (Layers) and Map tools. */
export const CARD_FAB_SLOTS = 2;
/** A card is never capped below this (a very short screen, e.g. landscape): the buttons step aside instead. */
export const MIN_CARD_PX = 150;
/** A card that gets at least this much room under all the buttons keeps them all (a tall phone): no Map tools. */
export const COMFORT_CARD_PX = 240;

/**
 * Which buttons show and which go behind Map tools, for `room` px from the top of the button column down to the card or
 * panel below it (less FAB_CLEAR_PX). All of them when they fit; else as many as fit with Map tools in the last slot. No
 * room for even one: none show (and no Map tools), so nothing is covered.
 */
export function fitFabs<T>(items: readonly T[], room: number, slot = FAB_SLOT_PX): { shown: T[]; more: T[] } {
  const fit = Math.max(0, Math.floor((room + FAB_GAP_PX) / slot));
  if (items.length <= fit) return { shown: [...items], more: [] };
  if (fit === 0) return { shown: [], more: [] };
  const n = fit - 1;
  return { shown: items.slice(0, n), more: items.slice(n) };
}

/**
 * The tallest a card may be (px), from its bottom (just above the toolbar) up: under all `count` buttons when that
 * leaves it COMFORT_CARD_PX or more (a tall phone keeps every button); else under CARD_FAB_SLOTS buttons (Layers and
 * Map tools; `keep` of them: the quick edit keeps EDIT_FAB_SLOTS). Never under MIN_CARD_PX: then fitFabs hides the
 * buttons it would cover.
 */
export function cardCap(cardBottom: number, fabsTop: number, count: number, slot = FAB_SLOT_PX, keep = CARD_FAB_SLOTS): number {
  const under = (n: number) => Math.round(cardBottom - fabsTop - (n * slot - FAB_GAP_PX) - FAB_CLEAR_PX);
  if (under(count) >= COMFORT_CARD_PX) return under(count);
  return Math.max(MIN_CARD_PX, under(Math.min(count, keep)));
}

/**
 * Buttons kept beside the spot card's quick edit on a short phone: Map tools only (Layers goes in it too), so the
 * sliders and the direction chips get one more button's height.
 */
export const EDIT_FAB_SLOTS = 1;

/**
 * What the "Map tools" button shows for the buttons behind it: the first one's icon and how many more ("◎ +2"), so it
 * reads as "the other map buttons", and the words a screen reader hears ("Map tools: My location and 2 more").
 */
export function toolsBadge<T>(more: readonly T[], name: (id: T) => string): { first: T | undefined; extra: number; aria: string } {
  const first = more[0];
  const extra = Math.max(0, more.length - 1);
  if (first === undefined) return { first, extra, aria: 'Map tools' };
  return { first, extra, aria: `Map tools: ${name(first)}${extra ? ` and ${extra} more` : ''}` };
}

/** True when a card still gets COMFORT_CARD_PX under all `count` buttons (see cardCap). */
export function cardComfort(cardBottom: number, fabsTop: number, count: number, slot = FAB_SLOT_PX): boolean {
  return cardBottom - fabsTop - (count * slot - FAB_GAP_PX) - FAB_CLEAR_PX >= COMFORT_CARD_PX;
}

/**
 * The buttons to lay out beside a card or panel. The last one (the compass) is left out when it's `optional` (the map is
 * north up and doesn't turn with you: nothing to put back) and keeping it would cost the others room: `allFit(n)` says
 * whether n buttons fit (comfortably, beside a card).
 */
export function fabsBeside<T>(items: readonly T[], optional: boolean, allFit: (n: number) => boolean): T[] {
  return optional && items.length > 1 && !allFit(items.length) ? items.slice(0, -1) : [...items];
}

/**
 * Where the clear map starts (px from the map's top): under the lowest overlay at the top (the search bar, the coordinate
 * and GPS pills, the wind label), plus `gap`; never above `min` (the search bar's usual bottom).
 */
export function overlayBottom(rects: readonly { bottom: number }[], mapTop: number, min = 100, gap = 6): number {
  return Math.max(min, ...rects.map((r) => Math.round(r.bottom - mapTop + gap)));
}

/** Reserve fixed rows so a changing fix or countdown never changes the layout. */
export function mapControlHeight(extraRows: number) {
  return 3 * 52 + 5 * FAB_SLOT_PX + 64 + extraRows * 68;
}
