/**
 * Where the map's area labels go ("Bench hunt area" on a saved shape, a public land name such as a WMA): one label
 * per name, inside the part of its area that's on the clear map, never under the search bar and pills, the map
 * buttons on the right or the panels at the bottom, and never cut off at the screen's edge.
 *
 * MapLibre places a point label for a polygon on its own (once per tile, wherever the tile puts it), so labels
 * ended up under the status bar, half under the map buttons or cut in two at the edge. Instead, once the map stops,
 * each area's on-screen outline is clipped to the clear map and its label point is the middle of what's left (pure
 * screen-space math; the map then draws the label at that point).
 */
import type { Box } from './stacking';

export type Pt = [number, number];

/** Sutherland–Hodgman: the part of a ring (screen pixels, open or closed) inside a box. */
export function clipRing(ring: Pt[], b: Box): Pt[] {
  let out = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring.slice();
  const edges: [(p: Pt) => boolean, (a: Pt, c: Pt) => Pt][] = [
    [(p) => p[0] >= b.x0, (a, c) => [b.x0, a[1] + ((c[1] - a[1]) * (b.x0 - a[0])) / (c[0] - a[0])]],
    [(p) => p[0] <= b.x1, (a, c) => [b.x1, a[1] + ((c[1] - a[1]) * (b.x1 - a[0])) / (c[0] - a[0])]],
    [(p) => p[1] >= b.y0, (a, c) => [a[0] + ((c[0] - a[0]) * (b.y0 - a[1])) / (c[1] - a[1]), b.y0]],
    [(p) => p[1] <= b.y1, (a, c) => [a[0] + ((c[0] - a[0]) * (b.y1 - a[1])) / (c[1] - a[1]), b.y1]],
  ];
  for (const [inside, cross] of edges) {
    if (!out.length) break;
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i];
      const prev = src[(i + src.length - 1) % src.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cross(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cross(prev, cur));
    }
  }
  return out;
}

/** A ring's area (pixels², always positive). */
export function ringArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

export function pointInRing([x, y]: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * A point well inside a ring: its centroid, or (a C or L shape, where the centroid falls outside) the middle of the
 * widest stretch of the ring along the centroid's row.
 */
export function insidePoint(ring: Pt[]): Pt | null {
  if (ring.length < 3) return null;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (!a) return null;
  const c: Pt = [cx / (3 * a), cy / (3 * a)];
  if (pointInRing(c, ring)) return c;
  // the row through the centroid: where it crosses the ring, sorted; inside stretches are pairs
  const xs: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > c[1] !== yj > c[1]) xs.push(((xj - xi) * (c[1] - yi)) / (yj - yi) + xi);
  }
  xs.sort((p, q) => p - q);
  let best: Pt | null = null;
  let width = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > width) {
      width = xs[i + 1] - xs[i];
      best = [(xs[i] + xs[i + 1]) / 2, c[1]];
    }
  }
  return best;
}

const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** A label's size before the map has drawn it (12 px text, wrapped at about 10 em like the map's labels). */
export function guessAreaLabel(text: string): { w: number; h: number } {
  const full = Math.ceil(text.length * 6.8);
  const lines = Math.max(1, Math.ceil(full / 120));
  return { w: Math.min(full, 120), h: lines * 15 };
}

/** The label's box (centered on its point) slid inside `room`, if it fits there at all. */
function fitInside(p: Pt, w: number, h: number, room: Box): Pt | null {
  if (room.x1 - room.x0 < w || room.y1 - room.y0 < h) return null;
  return [Math.min(Math.max(p[0], room.x0 + w / 2), room.x1 - w / 2), Math.min(Math.max(p[1], room.y0 + h / 2), room.y1 - h / 2)];
}
const boxAt = (p: Pt, w: number, h: number): Box => ({ x0: p[0] - w / 2, y0: p[1] - h / 2, x1: p[0] + w / 2, y1: p[1] + h / 2 });

/**
 * Rooms to try, in order: the whole clear map; then, where a label there would sit under a blocker (the map buttons),
 * the clear map beside it and below it.
 */
function rooms(clear: Box, blockers: Box[]): Box[] {
  const out = [clear];
  for (const b of blockers) {
    if (!hit(b, clear)) continue;
    out.push({ ...clear, x1: Math.min(clear.x1, b.x0 - 4) }); // left of it
    out.push({ ...clear, x0: Math.max(clear.x0, b.x1 + 4) }); // right of it
    out.push({ ...clear, y0: Math.max(clear.y0, b.y1 + 4) }); // below it
    out.push({ ...clear, y1: Math.min(clear.y1, b.y0 - 4) }); // above it
  }
  return out.filter((r) => r.x1 > r.x0 && r.y1 > r.y0);
}

/**
 * The label point (screen pixels) for an area given as outer rings on screen (a polygon's, or each part of a
 * multipolygon's, or several records of one named area), or null when too little of it is on the clear map to label.
 * `clear`: the map left clear on screen (below the top overlays, above the bottom panels, inside the edges);
 * `blockers`: boxes the label mustn't touch inside it (the map buttons).
 * `soft`: what the label should rather not cover (the spots' pins and labels, the map-center +): it moves within the
 * area to a free place nearest its middle; with none free, a `keep` label (a shape you drew) shows anyway at its middle
 * and any other (a public land name) is left off, so it never smudges a spot's name.
 */
export function areaLabelPoint(
  rings: Pt[][],
  size: { w: number; h: number },
  clear: Box,
  blockers: Box[] = [],
  soft: Box[] = [],
  keep = false,
): Pt | null {
  const { w, h } = size;
  // too small a sliver on the clear map (a corner peeking out under the buttons, a strip at the edge) gets no label:
  // what shows must be a fair share of the label's size, and at least half its width across (or the whole area)
  const whole = rings.reduce((s, r) => s + ringArea(r), 0);
  const wholeW = Math.max(...rings.flat().map((p) => p[0])) - Math.min(...rings.flat().map((p) => p[0]));
  const wholeH = Math.max(...rings.flat().map((p) => p[1])) - Math.min(...rings.flat().map((p) => p[1]));
  const enough = (part: number, c: Pt[]) => {
    if (!(part > 0 && part >= 0.2 * Math.min(whole, w * h))) return false;
    const xs = c.map((p) => p[0]);
    const ys = c.map((p) => p[1]);
    return Math.max(...xs) - Math.min(...xs) >= Math.min(w / 2, wholeW) - 0.5 && Math.max(...ys) - Math.min(...ys) >= Math.min(h, wholeH) - 0.5;
  };
  for (const room of rooms(clear, blockers)) {
    let best: Pt[] = [];
    let bestA = 0;
    for (const r of rings) {
      const c = clipRing(r, room);
      const a = c.length >= 3 ? ringArea(c) : 0;
      if (a > bestA) [best, bestA] = [c, a];
    }
    if (!enough(bestA, best)) continue;
    const p0 = insidePoint(best);
    const p = p0 && fitInside(p0, w, h, room);
    if (!p || blockers.some((b) => hit(b, boxAt(p, w, h)))) continue;
    if (!soft.some((b) => hit(b, boxAt(p, w, h)))) return p;
    return freeSpot(best, p, size, room, [...blockers, ...soft]) ?? (keep ? p : null);
  }
  return null;
}

/** The free place for a label inside a ring, nearest `near`: its box inside `room`, touching none of `avoid`. */
function freeSpot(ring: Pt[], near: Pt, { w, h }: { w: number; h: number }, room: Box, avoid: Box[]): Pt | null {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = 8;
  let best: Pt | null = null;
  let bestD = Infinity;
  for (let y = y0 + step / 2; y < y1; y += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      const d = Math.hypot(x - near[0], y - near[1]);
      if (d >= bestD || !pointInRing([x, y], ring)) continue;
      const b = boxAt([x, y], w, h);
      if (b.x0 < room.x0 || b.x1 > room.x1 || b.y0 < room.y0 || b.y1 > room.y1 || avoid.some((a) => hit(a, b))) continue;
      [best, bestD] = [[x, y], d];
    }
  }
  return best;
}

/**
 * The label point for a line (a saved line shape): the point along it nearest its middle (by length on screen) where
 * the label fits whole on the clear map, clear of the blockers; or null when none does.
 */
export function lineLabelPoint(line: Pt[], size: { w: number; h: number }, clear: Box, blockers: Box[] = [], soft: Box[] = []): Pt | null {
  const { w, h } = size;
  const pts: { p: Pt; at: number }[] = [];
  let len = 0;
  for (let i = 0; i < line.length; i++) {
    if (i === 0) {
      pts.push({ p: line[0], at: 0 });
      continue;
    }
    const [a, b] = [line[i - 1], line[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(d / 10));
    for (let k = 1; k <= n; k++) pts.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], at: len + (d * k) / n });
    len += d;
  }
  const mid = len / 2;
  const inRoom = (p: Pt, avoid: Box[]) => {
    const box = boxAt(p, w, h);
    return box.x0 >= clear.x0 && box.x1 <= clear.x1 && box.y0 >= clear.y0 && box.y1 <= clear.y1 && !avoid.some((b) => hit(b, box));
  };
  // clear of the spots too if it can be; else (it's a line you drew) clear of the buttons only
  for (const avoid of [[...blockers, ...soft], blockers]) {
    let best: Pt | null = null;
    let bestD = Infinity;
    for (const { p, at } of pts) {
      if (Math.abs(at - mid) < bestD && inRoom(p, avoid)) [best, bestD] = [p, Math.abs(at - mid)];
    }
    if (best) return best;
  }
  return null;
}
