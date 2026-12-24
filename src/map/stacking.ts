/**
 * Stacked spots on the map (two cameras and a feeder a few meters apart), so the map stays readable with no spot
 * selected. Pure screen-space layout, recomputed when the map stops moving (not every frame):
 *
 * 1. Grouping: markers whose pins overlap on screen (within STACK_PX, chained) become one group badge with a count
 *    ("3 spots"); a tap on it opens the "Which spot?" chooser. Zoomed in far enough, they split apart again.
 *    The selected spot never joins a group: selected mode wins (its marker stays enlarged, on top, labeled).
 * 2. Label collision: a label that would overlap a higher-priority label, or another marker's pin, is hidden; the
 *    pins stay. Priority: the selected spot, then the oldest spot first (a group counts as its oldest member), so
 *    which label wins doesn't change as you pan.
 * 3. Clear of the selected spot: a marker or badge that would sit under the selected pin or its label chip is pushed
 *    just clear of it (see clearOfSelected).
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
export const labelBox = (x: number, y: number, w: number, selected = false): Box => {
  const top = y + PIN_R + (selected ? SEL_LABEL_GAP : LABEL_GAP);
  return { x0: x - w / 2 - PAD, y0: top - PAD, x1: x + w / 2 + PAD, y1: top + (selected ? SEL_LABEL_H : LABEL_H) + PAD };
};

/** A shown marker (a spot or a group badge) for label placement. `rank`: lower wins; `w`: its label's width. */
export type Placed = { id: string; x: number; y: number; w: number; rank: number; selected?: boolean };

/**
 * Which labels to show: in rank order, a label shows if it overlaps no label already shown and no other marker's
 * pin. The selected spot's label (rank it first) always shows.
 */
export function placeLabels(items: Placed[]): Set<string> {
  const order = [...items].sort((a, b) => a.rank - b.rank);
  const pins = order.map((p) => ({ id: p.id, box: pinBox(p.x, p.y, p.selected) }));
  const shown: Box[] = [];
  const out = new Set<string>();
  for (const p of order) {
    const box = labelBox(p.x, p.y, p.w, p.selected);
    if (!p.selected) {
      if (shown.some((b) => hit(b, box))) continue;
      if (pins.some((q) => q.id !== p.id && hit(q.box, box))) continue;
    }
    shown.push(box);
    out.add(p.id);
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
 */
export function clearOfSelected(items: { id: string; x: number; y: number }[], sel: { x: number; y: number; w: number }): Map<string, [number, number]> {
  const box = selectedBox(sel.x, sel.y, sel.w);
  const r = PIN_R + PAD;
  const out = new Map<string, [number, number]>();
  for (const it of items) {
    if (!hit({ x0: it.x - r, y0: it.y - r, x1: it.x + r, y1: it.y + r }, box)) continue;
    const dy = it.y >= sel.y ? box.y1 - (it.y - r) : box.y0 - (it.y + r);
    const dx = it.x >= sel.x ? box.x1 - (it.x - r) : box.x0 - (it.x + r);
    out.set(it.id, Math.abs(dy) <= Math.abs(dx) ? [0, Math.ceil(dy)] : [Math.ceil(dx), 0]);
  }
  return out;
}
