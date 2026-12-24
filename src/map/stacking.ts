/**
 * Stacked spots on the map (two cameras and a feeder a few meters apart), so the map stays readable with no spot
 * selected. Pure screen-space layout, recomputed when the map stops moving (not every frame):
 *
 * 1. Grouping: markers whose pins overlap on screen (within STACK_PX, chained) become one group badge with a count
 *    ("3 spots"); a tap on it opens the "Which spot?" chooser. Zoomed in far enough, they split apart again.
 *    The selected spot never joins a group: selected mode wins (its marker stays enlarged, on top, labeled).
 * 2. Label collision: a label that would overlap a higher-priority label, another marker's pin, the controls over the
 *    map or the screen's edge moves beside or above its pin, then tries a short form ("Feeder came…"); only with no
 *    room for that either is it hidden (the pin stays).
 *    Priority: the selected spot, then the oldest spot first (a group counts as its oldest member), so which label
 *    wins doesn't change as you pan.
 * 3. Clear of the selected spot: a marker or badge that would sit under the selected pin or its label chip is pushed
 *    just clear of it, never under the spot card or the map buttons (see clearOfSelected).
 *
 * Field-of-view cones are not touched: they're drawn on the map for every spot as before.
 */
import { STACK_PX } from '../composables/spotSelection';

export type ScreenSpot = { id: string; x: number; y: number; created: number };
export type Stacks = { groups: string[][]; singles: string[] };

/** Oldest first, then by id: a stable order that doesn't depend on where the map is. */
const byAge = (a: { created: number; id: string }, b: { created: number; id: string }) =>
  a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Markers that overlap on screen, as groups (connected within `px`, so no two markers left showing overlap), each
 * oldest first, groups in the order of their oldest member; the rest as singles. `keepApart` (the selected spot) is
 * always a single. Off-screen spots may be left out by the caller: grouping only needs what's near the view.
 */
export function groupStacks(spots: ScreenSpot[], keepApart: string | null = null, px = STACK_PX): Stacks {
  const list = spots.filter((s) => s.id !== keepApart).sort(byAge);
  const n = list.length;
  // a uniform grid of px cells: only the 3x3 cells around a spot can hold a neighbor (200 spots: trivial either way)
  const cell = (v: number) => Math.floor(v / px);
  const grid = new Map<string, number[]>();
  list.forEach((s, i) => {
    const k = `${cell(s.x)},${cell(s.y)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  const seen = new Uint8Array(n);
  const groups: string[][] = [];
  const singles: string[] = keepApart && spots.some((s) => s.id === keepApart) ? [keepApart] : [];
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const comp = [i];
    for (let q = 0; q < comp.length; q++) {
      const s = list[comp[q]];
      const cx = cell(s.x);
      const cy = cell(s.y);
      for (let gx = cx - 1; gx <= cx + 1; gx++)
        for (let gy = cy - 1; gy <= cy + 1; gy++)
          for (const j of grid.get(`${gx},${gy}`) ?? []) {
            if (seen[j]) continue;
            if (Math.hypot(list[j].x - s.x, list[j].y - s.y) < px) {
              seen[j] = 1;
              comp.push(j);
            }
          }
    }
    if (comp.length === 1) singles.push(list[i].id);
    else groups.push(comp.sort((a, b) => a - b).map((j) => list[j].id));
  }
  return { groups, singles };
}

/** A box on screen (pixels). */
export type Box = { x0: number; y0: number; x1: number; y1: number };
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/**
 * A marker under the controls over the map (the search bar, the pills, the map buttons, the card or toolbar): it overlaps
 * one of them by more than `slack` px. Such a marker fades and takes no taps (see MapPage's fadeCovered), so a pin
 * half under the search bar plainly sits behind it, and a tap beside the bar never picks a pin hidden under it.
 */
export const underOverlay = (pin: Box, overlays: readonly Box[], slack = 2) =>
  overlays.some((o) => pin.x0 + slack < o.x1 && o.x0 + slack < pin.x1 && pin.y0 + slack < o.y1 && o.y0 + slack < pin.y1);

/** Pin geometry (see markers.css): 30 px across, centered on the spot; the label hangs below, centered. */
export const PIN_R = 15;
const LABEL_GAP = 2;
const LABEL_H = 16;
/** The selected pin is drawn 1.3x with two rings; its label sits lower, on a chip. */
const SEL_PIN_R = 26;
const SEL_LABEL_GAP = 8;
const SEL_LABEL_H = 19;
/** Labels a hair closer than touching still read as two: a little air around each. */
const PAD = 2;

export const pinBox = (x: number, y: number, selected = false): Box => {
  const r = selected ? SEL_PIN_R : PIN_R;
  return { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
};
/** Where a marker's label sits: under its pin (the usual place), or beside or above it when that's taken. */
export type LabelSide = 'below' | 'right' | 'left' | 'above';
/** The order sides are tried in: under the pin first, then right, left and above (the selected spot's: under only). */
export const LABEL_SIDES: LabelSide[] = ['below', 'right', 'left', 'above'];
export const labelBox = (x: number, y: number, w: number, selected = false, side: LabelSide = 'below'): Box => {
  if (selected || side === 'below') {
    const top = y + PIN_R + (selected ? SEL_LABEL_GAP : LABEL_GAP);
    return { x0: x - w / 2 - PAD, y0: top - PAD, x1: x + w / 2 + PAD, y1: top + (selected ? SEL_LABEL_H : LABEL_H) + PAD };
  }
  // beside the pin: centered on its middle row (see .lbl-right / .lbl-left in markers.css)
  if (side === 'right' || side === 'left') {
    const x0 = side === 'right' ? x + PIN_R + LABEL_GAP : x - PIN_R - LABEL_GAP - w;
    return { x0: x0 - PAD, y0: y - LABEL_H / 2 - PAD, x1: x0 + w + PAD, y1: y + LABEL_H / 2 + PAD };
  }
  const bottom = y - PIN_R - LABEL_GAP;
  return { x0: x - w / 2 - PAD, y0: bottom - LABEL_H - PAD, x1: x + w / 2 + PAD, y1: bottom + PAD };
};

/** A shown marker (a spot or a group badge) for label placement. `rank`: lower wins; `w`: its label's width. */
export type Placed = { id: string; x: number; y: number; w: number; rank: number; selected?: boolean };

/**
 * The short form of a crowded label: smaller type, cut to this width with "…" ("Feeder came…"; .lbl-short in
 * markers.css). The full name shows on tap (the selected spot's label is never cut short).
 */
export const SHORT_LABEL_W = 76;
/** Where each shown label sits; `short`: the ones in their short form. Labels left out are hidden (pins stay). */
export type LabelPlaces = Map<string, LabelSide> & { short: Set<string> };
/** A label's width as placed: its short form's when cut short. */
export const placedLabelW = (w: number, short: boolean) => (short ? Math.min(w, SHORT_LABEL_W) : w);

/**
 * Which labels to show, and on which side of their pin: in rank order, a label takes the first side (under the pin,
 * then right, left, above) where it overlaps no label already shown, no other marker's pin and nothing in `avoid`
 * (the search bar and pills, the map buttons, the card and bottom panels), and fits whole inside `view` (the map's
 * size, so no label is cut off at the screen's edge). A long label with no such side tries the four sides again in its
 * short form (SHORT_LABEL_W). Only with no room for that either it hides; its pin stays.
 * The selected spot's label (rank it first) always shows, in full, under its pin.
 */
export function placeLabels(items: Placed[], opts: { avoid?: Box[]; view?: { w: number; h: number } } = {}): LabelPlaces {
  const { avoid = [], view } = opts;
  const order = [...items].sort((a, b) => a.rank - b.rank);
  const pins = order.map((p) => ({ id: p.id, box: pinBox(p.x, p.y, p.selected) }));
  const shown: Box[] = [];
  const out = Object.assign(new Map<string, LabelSide>(), { short: new Set<string>() });
  const inView = (b: Box) => !view || (b.x0 >= 0 && b.y0 >= 0 && b.x1 <= view.w && b.y1 <= view.h);
  const free = (p: Placed, box: Box) =>
    inView(box) && !shown.some((b) => hit(b, box)) && !pins.some((q) => q.id !== p.id && hit(q.box, box)) && !avoid.some((b) => hit(b, box));
  for (const p of order) {
    if (p.selected) {
      const box = labelBox(p.x, p.y, p.w, true);
      shown.push(box);
      out.set(p.id, 'below');
      continue;
    }
    // full width first; a long label then tries its short form before it hides
    for (const short of p.w > SHORT_LABEL_W ? [false, true] : [false]) {
      const side = LABEL_SIDES.find((sd) => free(p, labelBox(p.x, p.y, placedLabelW(p.w, short), false, sd)));
      if (!side) continue;
      shown.push(labelBox(p.x, p.y, placedLabelW(p.w, short), false, side));
      out.set(p.id, side);
      if (short) out.short.add(p.id);
      break;
    }
  }
  return out;
}

/** A label's width before it's been measured (bold 12 px text, capped like .wp-label's max-width). */
export const guessLabelWidth = (text: string, max = 130) => Math.min(max, Math.ceil(text.length * 7.4));

/** Group badge text. */
export const groupLabel = (n: number) => `${n} spots`;

/** The room the selected spot takes on screen: its enlarged, ringed pin and the label chip under it. */
export const selectedBox = (x: number, y: number, w: number): Box => {
  const p = pinBox(x, y, true);
  const l = labelBox(x, y, w, true);
  return { x0: Math.min(p.x0, l.x0), y0: p.y0, x1: Math.max(p.x1, l.x1), y1: l.y1 };
};

/**
 * Markers (spots or group badges) that would sit under the selected spot's pin or label chip, where the two read as
 * one smudge ("3 spots" under "Blind"), each with the shortest push (pixels, up, down, left or right) that clears
 * them of it. The ones already clear are left out. Placement, not location: a tap on a pushed badge still lists its
 * spots.
 *
 * `avoid`: boxes a pushed marker must not land under, even partly (the spot card at the bottom, the map buttons on
 * the right): of the four pushes, the shortest that keeps its pin and label out of them is used. Only if all four
 * would, the shortest one is (a badge half under the card still beats one hidden under the selected pin).
 */
export function clearOfSelected(
  items: { id: string; x: number; y: number; w?: number }[],
  sel: { x: number; y: number; w: number },
  avoid: Box[] = [],
): Map<string, [number, number]> {
  const box = selectedBox(sel.x, sel.y, sel.w);
  const r = PIN_R + PAD;
  const out = new Map<string, [number, number]>();
  for (const it of items) {
    if (!hit({ x0: it.x - r, y0: it.y - r, x1: it.x + r, y1: it.y + r }, box)) continue;
    const pushes: [number, number][] = [
      [0, Math.ceil(box.y1 - (it.y - r))], // down
      [0, Math.floor(box.y0 - (it.y + r))], // up
      [Math.ceil(box.x1 - (it.x - r)), 0], // right
      [Math.floor(box.x0 - (it.x + r)), 0], // left
    ];
    // shortest first; on a tie, the side the marker is already on (as before: below or right of the pin goes down/right)
    const side = (p: [number, number]) => (p[1] ? (p[1] > 0) === (it.y >= sel.y) : (p[0] > 0) === (it.x >= sel.x)) ? 0 : 1;
    pushes.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]) || side(a) - side(b));
    const clear = (p: [number, number]) => {
      const pin = pinBox(it.x + p[0], it.y + p[1]);
      const label = it.w ? labelBox(it.x + p[0], it.y + p[1], it.w) : pin;
      return !avoid.some((b) => hit(b, pin) || hit(b, label));
    };
    out.set(it.id, pushes.find(clear) ?? pushes[0]);
  }
  return out;
}

/** The map-center crosshair's half size (28 px icon, see .center-mark in MapPage). */
export const CENTER_MARK_R = 14;

/**
 * Would the map-center crosshair sit on a pin (the selected spot's, or the spot a scent cone was asked from)?
 * Then it's hidden, so the pin, its rings and the cone's start read clearly.
 */
export const centerMarkCovers = (cx: number, cy: number, pins: { x: number; y: number; selected?: boolean }[]) => {
  const mark = { x0: cx - CENTER_MARK_R, y0: cy - CENTER_MARK_R, x1: cx + CENTER_MARK_R, y1: cy + CENTER_MARK_R };
  return pins.some((p) => hit(mark, pinBox(p.x, p.y, p.selected)));
};
