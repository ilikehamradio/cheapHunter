/**
 * Teach, one photo at a time: which animals are in it, which one is asked about next, and where their outlines go.
 * The same rules as the server's older Teach page (teach.js). Nothing here touches the page or the network.
 */
import type { Crop } from './teach';

/** The part of the photo a picture shows, or a box in the photo: 0 to 1 of the whole photo. */
export type Area = { x: number; y: number; w: number; h: number };

/**
 * One box on an animal. label: the owner's answer so far; done: answered. k: which animal of the photo it is, from 1
 * (two boxes on the same animal share it). box: null from an older server (one animal, no outlines).
 */
export type Item = Crop & { box: Area | null; same: number[]; done: boolean; k: number };

/** The one asked for first, then left to right; boxes on the same animal are one animal. */
export function arrange(crops: { crop: Crop; box: Area; same: number[] }[], first: number): { items: Item[]; n: number } {
  const mid = (b: Area) => b.x + b.w / 2;
  const items: Item[] = [...crops]
    .sort((a, b) => Number(b.crop.id === first) - Number(a.crop.id === first) || mid(a.box) - mid(b.box))
    .map((c) => ({ ...c.crop, box: c.box, same: c.same, done: !!c.crop.label, k: 0 }));
  let n = 0;
  items.forEach((c, i) => {
    const twin = items.slice(0, i).find((o) => o.same.includes(c.id) || c.same.includes(o.id));
    c.k = twin ? twin.k : ++n;
  });
  return { items, n };
}

/** The next animal to ask about: not a second box on one that's answered ("Not an animal" was about that box alone). */
export const nextOf = (items: Item[]): Item | null =>
  items.find((c) => !c.done && !items.some((o) => o !== c && o.k === c.k && o.done && o.label !== 'none')) ?? null;

/** The one box drawn for each animal: the one asked about, else the answered one, else its first. Small ones on top. */
export function drawn(items: Item[], cur: Item | null): Item[] {
  const by = new Map<number, { c: Item; v: number }>();
  for (const c of items) {
    if (!c.box) continue;
    const v = c === cur ? 3 : c.done && c.label !== 'none' ? 2 : c.done ? 0 : 1;
    const o = by.get(c.k);
    if (!o || v > o.v) by.set(c.k, { c, v });
  }
  return [...by.values()].map((x) => x.c).sort((a, b) => b.box!.w * b.box!.h - a.box!.w * a.box!.h);
}

/** A tap at (px, py) on a picture of W x H pixels: the smallest box under it, else the nearest within a fingertip. */
export function hit(boxes: Item[], area: Area, px: number, py: number, W: number, H: number): Item | null {
  const rs = boxes
    .filter((c) => c.box)
    .map((c) => {
      const b = c.box!;
      const l = ((b.x - area.x) / area.w) * W,
        t = ((b.y - area.y) / area.h) * H,
        w = (b.w / area.w) * W,
        h = (b.h / area.h) * H;
      const dx = Math.abs(px - l - w / 2),
        dy = Math.abs(py - t - h / 2);
      return { c, size: w * h, d: Math.hypot(dx, dy), on: dx <= w / 2 + 6 && dy <= h / 2 + 6, near: dx <= Math.max(22, w / 2) && dy <= Math.max(22, h / 2) };
    });
  const on = rs.filter((r) => r.on).sort((a, b) => a.size - b.size)[0] ?? rs.filter((r) => r.near).sort((a, b) => a.d - b.d)[0];
  return on ? on.c : null;
}

/** The server's X-CHF-Area header ("x,y,w,h"), or null when it isn't there or isn't usable. */
export function areaOf(text: unknown): Area | null {
  if (typeof text !== 'string' || !text.trim()) return null;
  const v = text.split(',').map(Number);
  if (v.length !== 4 || !v.every(Number.isFinite) || v[2] <= 0 || v[3] <= 0) return null;
  return { x: v[0], y: v[1], w: v[2], h: v[3] };
}

/** Where a box is drawn on the picture, a little outside the animal but never off the picture. */
export function outline(box: Area, area: Area): Record<'left' | 'top' | 'right' | 'bottom', string> {
  const side = (v: number) => `max(3px, calc(${(100 * v).toFixed(3)}% - 6px))`;
  return {
    left: side((box.x - area.x) / area.w),
    top: side((box.y - area.y) / area.h),
    right: side(1 - (box.x + box.w - area.x) / area.w),
    bottom: side(1 - (box.y + box.h - area.y) / area.h),
  };
}

/**
 * An animal that's small in the picture gets a close-up beside it, on the side with more room, never over the animal.
 * wide: its share of the picture's width. null: large enough to judge as it is.
 */
export function closeUp(box: Area, area: Area): { side: 'left' | 'right'; wide: number } | null {
  const w = box.w / area.w,
    left = (box.x - area.x) / area.w,
    right = 1 - left - w;
  if (w >= 0.22 || box.h / area.h >= 0.5) return null;
  return { side: left >= right ? 'left' : 'right', wide: Math.min(0.46, Math.max(left, right) - 0.03) };
}

/** Do two boxes overlap? An answer written in full on one that overlaps the asked one would cover that animal. */
export const touching = (a: Area, b: Area): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** "Dec 21, 9:20 PM", as the older pages say it; '' for junk. */
export function whenOf(ts: string): string {
  const d = new Date(`${ts}Z`);
  return Number.isNaN(+d) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}
