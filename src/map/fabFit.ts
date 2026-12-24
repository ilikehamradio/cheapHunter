/**
 * The round map buttons on the right (Layers, My location, Mark spot, Scent cone, the compass) on short phones: a card
 * (a spot, a parcel, "Which spot?") or the measure panel at the bottom never covers one. The buttons that don't fit
 * above it step behind a "More" button, which lists them; the card's height is capped so at least Layers and More fit.
 */

/** One round button with its label under it (46 + 2 + 14 px), and the 6 px gap to the next. */
export const FAB_SLOT_PX = 68;
const FAB_GAP_PX = 6;
/** Space kept between the last button and the card's top. */
export const FAB_CLEAR_PX = 8;
/** Buttons kept beside an open card when the screen is short: the first (Layers) and More. */
export const CARD_FAB_SLOTS = 2;
/** A card is never capped below this (a very short screen, e.g. landscape): the buttons step aside instead. */
export const MIN_CARD_PX = 150;
/** A card that gets at least this much room under all the buttons keeps them all (a tall phone): no More. */
export const COMFORT_CARD_PX = 240;

/**
 * Which buttons show and which go behind More, for `room` px from the top of the button column down to the card or
 * panel below it (less FAB_CLEAR_PX). All of them when they fit; else as many as fit with More in the last slot. No
 * room for even one: none show (and no More), so nothing is covered.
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
 * More). Never under MIN_CARD_PX: then fitFabs hides the buttons it would cover.
 */
export function cardCap(cardBottom: number, fabsTop: number, count: number, slot = FAB_SLOT_PX): number {
  const under = (n: number) => Math.round(cardBottom - fabsTop - (n * slot - FAB_GAP_PX) - FAB_CLEAR_PX);
  if (under(count) >= COMFORT_CARD_PX) return under(count);
  return Math.max(MIN_CARD_PX, under(Math.min(count, CARD_FAB_SLOTS)));
}
