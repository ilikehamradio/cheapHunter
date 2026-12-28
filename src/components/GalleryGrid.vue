<script setup lang="ts">
/**
 * The Gallery's grid: whole pictures by day, for any number of photos. The page has its full length from the start (the
 * days' counts), and only the tiles around the screen exist: made and removed by hand, not by Vue, so a fling through
 * fifty thousand photos has nothing to compare or redraw, only a few new tiles a frame. A tile never changes size or
 * place: a quiet box, then the picture, decoded beforehand, in a short fade.
 *
 * Gestures: a tap opens (or, while selecting, picks); a long press starts selecting (not with `look`). The
 * keyboard: Tab, Enter, Space, the arrow keys, Home and End.
 */
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { dayAt, dayTitle, HEAD, layout, sameFilter, slices, type GalleryList, type GalleryThumbs, type GalleryPhoto, type Grid, type Place } from '../lib/gallery';
import { fmtClock } from '../lib/serverPhotos';

const props = defineProps<{
  list: GalleryList;
  thumbs: GalleryThumbs;
  /** The photos picked, by id. */
  picked: Map<number, unknown>;
  selecting: boolean;
  /** Looking only: a key that may not save has nothing to pick photos for. */
  look?: boolean;
  camera: (id: string | null) => string;
  /** Where the page was when it was left (where()). */
  start?: { key: string; off: number } | null;
}>();
const emit = defineEmits<{
  open: [at: Place];
  /** Picked or unpicked; range: with Shift, from the last one. */
  pick: [at: Place, range: boolean];
  day: [key: string];
  trouble: [e: unknown];
  /** While it scrolls: the day at the top. */
  view: [day: string];
}>();

type Tile = { el: HTMLButtonElement; img: HTMLImageElement; id: number };
type Box = { key: string; el: HTMLElement; head: HTMLElement; tick: HTMLButtonElement; count: HTMLElement; tiles: Map<number, Tile> };

let canvas!: HTMLElement;
let scroller: HTMLElement | null = null;
let grid: Grid = layout([], 360);
let top = 0; // the canvas's place in the scrolled page
let view = { y: 0, h: 800 };
const boxes = new Map<string, Box>();
const byId = new Map<number, Tile>();
let raf = 0;
let alive = false;
let focused: Place | null = null;

// ---- the tiles

const make = (tag: string, cls: string) => Object.assign(document.createElement(tag), { className: cls });

function makeBox(key: string): Box {
  const el = make('section', 'day');
  const head = make('div', 'head');
  const h = make('h2', 'title');
  h.textContent = dayTitle(key);
  const count = make('span', 'count');
  const tick = make('button', 'tick') as HTMLButtonElement;
  tick.type = 'button';
  tick.dataset.day = key;
  tick.dataset.test = 'gallery-day';
  tick.append(make('i', 'ring'));
  head.append(h, count, tick);
  el.append(head);
  return { key, el, head, tick, count, tiles: new Map() };
}

function makeTile(key: string, i: number): Tile {
  const el = make('button', 'tile') as HTMLButtonElement;
  el.type = 'button';
  el.dataset.test = 'gallery-tile';
  el.dataset.day = key;
  el.dataset.i = String(i);
  el.tabIndex = -1;
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  el.append(img, make('i', 'ring'));
  const col = i % grid.cols,
    row = Math.floor(i / grid.cols);
  el.style.transform = `translate(${col * (grid.tile + grid.gap)}px, ${HEAD + row * grid.row}px)`;
  return { el, img, id: 0 };
}

/** The photo's words, and its picture if it's here. */
function fill(t: Tile, key: string, i: number) {
  const p = props.list.photo({ key, i });
  if (!p || t.id === p.id) return;
  if (byId.get(t.id) === t) byId.delete(t.id);
  t.id = p.id;
  byId.set(p.id, t);
  label(t, p);
  mark(t);
  draw(t, false);
}
function label(t: Tile, p: GalleryPhoto) {
  const words = [p.ts ? fmtClock(p.ts) : 'No date', p.ts ? dayTitle(p.day) : '', props.camera(p.camera)].filter(Boolean).join(', ');
  t.el.setAttribute('aria-label', `Photo, ${words}`);
  t.el.title = props.camera(p.camera) + (p.ts ? ` · ${fmtClock(p.ts)}` : '');
}

function draw(t: Tile, fade: boolean) {
  const u = props.thumbs.urls.get(t.id);
  t.el.classList.toggle('bad', props.thumbs.bad.has(t.id));
  if (!u) {
    t.img.removeAttribute('src');
    t.img.className = '';
    return;
  }
  if (t.img.getAttribute('src') === u) return;
  const { id, img } = t;
  img.src = u;
  const on = () => t.id === id && (img.className = fade ? 'on fade' : 'on');
  if (typeof img.decode !== 'function') return void on();
  img.decode().then(on, () => {
    // replaced or removed meanwhile, or not a picture at all
    if (t.id === id && img.isConnected && img.getAttribute('src') === u && img.complete && !img.naturalWidth) props.thumbs.broken(id);
  });
}

function mark(t: Tile) {
  const on = props.selecting && props.picked.has(t.id);
  t.el.classList.toggle('picked', on);
  if (props.selecting) (t.el.setAttribute('role', 'checkbox'), t.el.setAttribute('aria-checked', String(on)));
  else (t.el.removeAttribute('role'), t.el.removeAttribute('aria-checked'));
}

function markDay(b: Box) {
  const d = props.list.day(b.key);
  if (!d) return;
  b.count.textContent = d.n.toLocaleString('en-US');
  b.tick.hidden = !props.selecting;
  if (!props.selecting) return;
  const all = d.photos.length >= d.n && d.photos.every((p) => props.picked.has(p.id));
  b.tick.classList.toggle('on', all);
  b.tick.setAttribute('aria-label', `${all ? 'Unselect' : 'Select'} all of ${dayTitle(b.key)}`);
  b.tick.setAttribute('aria-pressed', String(all));
}

// ---- what's around the screen

/** Tiles made in one frame past the ones on screen: the rest wait for the next frame. */
const A_FRAME = 24;

function render() {
  raf = 0;
  if (!alive || !scroller) return;
  const { list } = props;
  const { y, h } = view;
  const near = slices(list.days, grid, y - h * 1.5, y + h * 2.5);
  const keep = new Map(near.map((s) => [list.days[s.d].key, s]));
  for (const [k, b] of boxes) if (!keep.has(k)) dropBox(b);
  let made = 0,
    later = false;
  // on screen first, then below, then above: what a scroll reaches next
  const rows = (y0: number, y1: number, must: boolean) => {
    for (const s of slices(list.days, grid, y0, y1)) {
      const { key } = list.days[s.d];
      let b = boxes.get(key);
      if (!b) {
        b = makeBox(key);
        place(b, s.top, s.height);
        boxes.set(key, b);
        const after = [...boxes.values()].filter((x) => x !== b).find((x) => list.days.findIndex((d) => d.key === x.key) > s.d);
        canvas.insertBefore(b.el, after?.el ?? null);
        markDay(b);
      }
      for (let i = s.from; i < s.to; i++) {
        let t = b.tiles.get(i);
        if (!t) {
          if (!must && made >= A_FRAME) return void (later = true);
          made++;
          t = makeTile(key, i);
          b.tiles.set(i, t);
          put(b, t, i);
        }
        fill(t, key, i);
      }
    }
  };
  rows(y, y + h, true);
  rows(y + h, y + h * 2.5, false);
  if (!later) rows(y - h * 1.5, y, false);
  for (const b of boxes.values()) {
    const s = keep.get(b.key)!;
    for (const [i, t] of b.tiles) if (i < s.from || i >= s.to) dropTile(b, i, t);
  }
  tabStop();
  if (later) ask();
  want();
}
const ask = () => void (raf ||= requestAnimationFrame(render));

/** In the page's order, for the keyboard and a screen reader. */
function put(b: Box, t: Tile, i: number) {
  const next = b.tiles.get(i + 1);
  if (next) return void b.el.insertBefore(t.el, next.el);
  const prev = b.tiles.get(i - 1);
  if (prev) return void prev.el.after(t.el);
  let after: Element | null = null;
  for (const [k, x] of b.tiles) if (k > i && x !== t && (!after || k < Number((after as HTMLElement).dataset.i))) after = x.el;
  b.el.insertBefore(t.el, after);
}
function place(b: Box, y: number, height: number) {
  // not a transform: a sticky heading wouldn't count it
  b.el.style.top = `${y}px`;
  b.el.style.height = `${height}px`;
}
function dropTile(b: Box, i: number, t: Tile) {
  t.el.remove();
  b.tiles.delete(i);
  if (byId.get(t.id) === t) byId.delete(t.id);
  t.id = 0;
}
function dropBox(b: Box) {
  for (const [i, t] of b.tiles) dropTile(b, i, t);
  b.el.remove();
  boxes.delete(b.key);
}

/** The small pictures wanted, nearest to the screen first; asked again a few times a second while it scrolls. */
let wantTimer: ReturnType<typeof setTimeout> | undefined;
let wantAt = 0;
function want() {
  clearTimeout(wantTimer);
  const wait = 80 - (performance.now() - wantAt);
  if (wait > 0) return void (wantTimer = setTimeout(want, wait));
  if (!alive) return;
  const { y, h } = view,
    mid = y + h / 2;
  const out: [number, number][] = [];
  for (const s of slices(props.list.days, grid, y - h, y + h * 2)) {
    const d = props.list.days[s.d];
    for (let i = s.from; i < s.to; i++) {
      const p = d.photos[i];
      if (p) out.push([Math.abs(s.top + HEAD + Math.floor(i / grid.cols) * grid.row - mid), p.id]);
    }
  }
  if (out.length) wantAt = performance.now();
  props.thumbs.show(out.sort((a, b) => a[0] - b[0]).map((x) => x[1]));
  void pump();
}

/** The photos' own list, a few screens ahead, one page at a time; always the part wanted now. */
let pumping = false;
let failed = false;
async function pump() {
  if (pumping || failed) return;
  pumping = true;
  try {
    for (;;) {
      if (!alive) return;
      const { y, h } = view,
        l = props.list;
      let miss: Place | null = null;
      for (const [a, b] of [[y, y + h], [y + h, y + h * 5], [y - h * 2, y]]) {
        for (const s of slices(l.days, grid, a, b)) {
          const d = l.days[s.d];
          if (!miss && !d.done && s.to > s.from && !d.photos[s.to - 1]) miss = { key: d.key, i: s.to - 1 };
        }
        if (miss) break;
      }
      if (!miss) return;
      const m = miss;
      await l.load(m.key, m.i, () => {
        // a huge day scrolled past isn't walked to its end
        const k = l.days.findIndex((d) => d.key === m.key);
        return alive && l === props.list && k >= 0 && slices(l.days, grid, view.y - view.h * 2, view.y + view.h * 5).some((s) => s.d === k);
      });
    }
  } catch (e) {
    failed = true;
    emit('trouble', e);
  } finally {
    pumping = false;
  }
}

// ---- scrolling

function onScroll() {
  if (!scroller || !alive) return;
  view.y = scroller.scrollTop - top;
  const d = props.list.days[dayAt(grid, Math.max(0, view.y))];
  if (d) emit('view', d.key);
  ask();
}

/** The width or the days changed: laid out again with what was at the top still there. */
function relayout() {
  if (!canvas) return;
  const old = grid,
    days = props.list.days;
  let hold: { key: string; i: number; off: number } | null = null;
  if (view.y > 0 && lastDays.length) {
    const k = dayAt(old, view.y);
    const rows = Math.max(0, (view.y - old.tops[k] - HEAD) / old.row);
    hold = { key: lastDays[k], i: Math.floor(rows) * old.cols, off: view.y < old.tops[k] + HEAD ? view.y - old.tops[k] : HEAD + (rows % 1) * old.row };
  }
  const width = canvas.clientWidth || old.width;
  grid = layout(days, width);
  lastDays = days.map((d) => d.key);
  canvas.style.height = `${grid.height}px`;
  canvas.style.setProperty('--tw', `${grid.tile}px`);
  canvas.style.setProperty('--th', `${grid.row - grid.gap}px`);
  const same = old.cols === grid.cols && old.tile === grid.tile;
  for (const b of [...boxes.values()]) {
    const k = days.findIndex((d) => d.key === b.key);
    if (k < 0 || !same) dropBox(b);
    else {
      place(b, grid.tops[k], HEAD + Math.ceil(days[k].n / grid.cols) * grid.row);
      for (const [i, t] of b.tiles) if (i >= days[k].n) dropTile(b, i, t);
      markDay(b);
    }
  }
  if (hold && scroller) {
    const k = days.findIndex((d) => d.key === hold.key);
    if (k >= 0) {
      const y = grid.tops[k] + (hold.i || hold.off >= HEAD ? Math.floor(hold.i / grid.cols) * grid.row : 0) + hold.off;
      if (Math.abs(y - view.y) >= 1) scroller.scrollTop = y + top;
    }
  }
  measure();
  ask();
}
let lastDays: string[] = [];

function measure() {
  if (!scroller) return;
  view.h = scroller.clientHeight || 800;
  top = Math.round(canvas.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop) || 0;
  view.y = scroller.scrollTop - top;
}

const goY = (y: number) => {
  if (!scroller) return;
  scroller.scrollTop = Math.max(0, y + top);
  onScroll();
};
/** A day to the top of the screen. */
function goDay(key: string) {
  const k = props.list.days.findIndex((d) => d.key === key);
  if (k >= 0) goY(grid.tops[k]);
}
const topOf = (at: Place) => {
  const k = props.list.days.findIndex((d) => d.key === at.key);
  return k < 0 ? 0 : grid.tops[k] + HEAD + Math.floor(at.i / grid.cols) * grid.row;
};
/** A photo's tile is on screen, scrolling only as far as that takes. partly: a piece of it is enough. */
function reveal(at: Place, partly = false) {
  const y = topOf(at);
  if (partly && y + grid.row > view.y + HEAD && y < view.y + view.h) return;
  if (y < view.y + HEAD) goY(y - HEAD);
  else if (y + grid.row > view.y + view.h) goY(y + grid.row - view.h + 8);
  if (raf) cancelAnimationFrame(raf);
  render();
}
const tileAt = (at: Place) => boxes.get(at.key)?.tiles.get(at.i)?.el ?? null;

// ---- taps, long presses and drags

const placeOf = (el: EventTarget | null): Place | null => {
  const t = (el as Element | null)?.closest?.<HTMLElement>('.tile');
  return t ? { key: t.dataset.day!, i: Number(t.dataset.i) } : null;
};
const HOLD_MS = 420;
let press: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
/** The click that ends a long press isn't a tap. */
let eatClick = false;
const letGo = () => {
  if (press) clearTimeout(press.timer);
  press = null;
};
function down(e: PointerEvent) {
  eatClick = false;
  letGo();
  const at = placeOf(e.target);
  if (!at || props.look || e.pointerType === 'mouse' || !e.isPrimary) return;
  const timer = setTimeout(() => {
    press = null;
    eatClick = true;
    emit('pick', at, false);
  }, HOLD_MS);
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, timer };
}
function move(e: PointerEvent) {
  if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) letGo();
}
/** Android's own long-press menu for a picture. */
const noMenu = (e: Event) => {
  if (props.look || press || eatClick) e.preventDefault();
};

function click(e: MouseEvent) {
  if (eatClick) return void (eatClick = false);
  const t = e.target as Element;
  const day = t.closest<HTMLElement>('.tick');
  if (day) return void emit('day', day.dataset.day!);
  const at = placeOf(t);
  if (!at) return;
  focused = at;
  // the ring at the corner (a mouse over a tile shows it) picks, with nothing selected yet too
  if (props.selecting || (!props.look && (e.shiftKey || t.closest('.ring')))) emit('pick', at, e.shiftKey);
  else emit('open', at);
}

function tabStop() {
  const at = focused && tileAt(focused) ? focused : null;
  let first = !at;
  for (const b of boxes.values())
    for (const [i, t] of b.tiles) {
      const on = at ? b.key === at.key && i === at.i : first && grid.tops[0] !== undefined && topOf({ key: b.key, i }) >= view.y;
      t.el.tabIndex = on ? 0 : -1;
      if (on) first = false;
    }
}
function key(e: KeyboardEvent) {
  const at = placeOf(e.target);
  if (!at) return;
  const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: grid.cols, ArrowUp: -grid.cols }[e.key];
  let to: Place | null = at;
  if (by) for (let k = 0; k < Math.abs(by); k++) to = props.list.step(to!, by > 0 ? 1 : -1) ?? to;
  else if (e.key === 'Home') to = props.list.step({ key: props.list.days[0].key, i: -1 }, 1);
  else if (e.key === 'End') {
    const d = props.list.days[props.list.days.length - 1];
    to = { key: d.key, i: d.n - 1 };
  } else if (e.key === ' ' && props.selecting) to = null;
  else return;
  e.preventDefault();
  if (!to) return emit('pick', at, e.shiftKey);
  focus(to);
}
function focus(at: Place, partly = false) {
  focused = at;
  reveal(at, partly);
  tileAt(at)?.focus({ preventScroll: true });
}

// ---- life

let sizes: ResizeObserver | null = null;
const stops: (() => void)[] = [];
onMounted(async () => {
  const content = canvas.closest('ion-content') as (HTMLElement & { getScrollElement?: () => Promise<HTMLElement> }) | null;
  scroller = (await content?.getScrollElement?.().catch(() => null)) ?? content ?? (document.scrollingElement as HTMLElement);
  if (gone || !scroller) return;
  scroller.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('pointerup', letGo);
  window.addEventListener('pointercancel', letGo);
  if (typeof ResizeObserver === 'function') {
    sizes = new ResizeObserver(() => {
      const w = Math.max(200, Math.floor(canvas.clientWidth));
      if (w !== grid.width && canvas.clientWidth) relayout();
      else if (canvas.clientWidth) (measure(), ask());
    });
    sizes.observe(canvas);
    sizes.observe(scroller);
  }
  alive = true;
  measure();
  relayout();
  if (props.start) {
    const k = props.list.days.findIndex((d) => d.key === props.start!.key);
    if (k >= 0) goY(grid.tops[k] + props.start.off);
  }
  render();
});
/** The place on the page now: a day, and how far into it. */
function where(): { key: string; off: number } | null {
  const k = dayAt(grid, Math.max(0, view.y));
  return view.y > 0 && props.list.days[k] ? { key: props.list.days[k].key, off: view.y - grid.tops[k] } : null;
}
let gone = false;
onBeforeUnmount(() => {
  gone = true;
  alive = false;
  letGo();
  clearTimeout(wantTimer);
  cancelAnimationFrame(raf);
  sizes?.disconnect();
  scroller?.removeEventListener('scroll', onScroll);
  window.removeEventListener('pointerup', letGo);
  window.removeEventListener('pointercancel', letGo);
  stops.forEach((s) => s());
});

// a picture came (or can't): its own tile only
stops.push(
  watch(
    () => props.thumbs,
    (t) => {
      t.onChange = (id) => {
        const x = byId.get(id);
        if (x) draw(x, true);
      };
    },
    { immediate: true },
  ),
  watch(() => [props.list, props.list.rev.value] as const, ([l], [was]) => {
    if (l !== was) {
      failed = false;
      // the same cameras and animal again: what's on screen stays, and only what changed is drawn
      if (!sameFilter(l, was)) (focused = null), boxes.forEach((b) => dropBox(b));
    }
    const tall = layout(props.list.days, grid.width).height;
    if (l !== was || tall !== grid.height || lastDays.length !== l.days.length) relayout();
    boxes.forEach(markDay);
    ask();
  }),
  // the cameras' names came after the photos
  watch(
    () => props.camera,
    () => {
      for (const b of boxes.values())
        for (const [i, t] of b.tiles) {
          const p = props.list.photo({ key: b.key, i });
          if (p && p.id === t.id) label(t, p);
        }
    },
  ),
  watch(() => [props.selecting, props.picked.size, [...props.picked.keys()].join()] as const, () => {
    byId.forEach(mark);
    boxes.forEach(markDay);
  }),
);

/** The screen is left (its place kept) and entered again. */
function pause() {
  alive = false;
  letGo();
  props.thumbs.pause();
}
function resume() {
  if (!scroller) return;
  alive = true;
  failed = false;
  measure();
  render();
}
defineExpose({ where, goDay, goTop: () => goY(-top), reveal, tileAt, focus, pause, resume });
</script>

<template>
  <div
    :ref="(el) => (canvas = el as HTMLElement)"
    class="canvas"
    :class="{ selecting, look }"
    data-test="gallery-grid"
    @pointerdown="down"
    @pointermove="move"
    @click="click"
    @keydown="key"
    @contextmenu="noMenu"
  />
</template>

<style scoped>
.canvas {
  position: relative;
  /* its own layer of layout: nothing in it can move the page around it */
  contain: layout style;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.canvas :deep(.day) {
  position: absolute;
  left: 0;
  right: 0;
  contain: layout style;
  pointer-events: none;
}
.canvas :deep(.head) {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 48px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 4px;
  background: var(--ch-bg);
}
.canvas :deep(.title) {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.canvas :deep(.count) {
  font-size: 13px;
  color: var(--ch-sub);
}
.canvas :deep(.tile) {
  position: absolute;
  left: 0;
  top: 0;
  width: var(--tw);
  height: var(--th);
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: var(--ch-soft-2);
  contain: strict;
  pointer-events: auto;
  cursor: pointer;
  touch-action: manipulation;
}
.canvas :deep(.tile img) {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  opacity: 0;
  transform-origin: center;
}
.canvas :deep(.tile img.on) {
  opacity: 1;
}
.canvas :deep(.tile img.fade) {
  transition: opacity 0.14s linear;
}
.canvas :deep(.tile.bad)::after {
  content: 'Can’t be opened';
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
  font-size: 12px;
  color: var(--ch-sub);
}
.canvas :deep(.tile:focus-visible),
.canvas :deep(.tick:focus-visible) {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
/* the check: empty ring, or filled and checked */
.canvas :deep(.ring) {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 2px solid #fff;
  background: rgba(0, 0, 0, 0.35);
  opacity: 0;
}
.look :deep(.tile .ring) {
  display: none;
}
.selecting :deep(.tile .ring) {
  opacity: 1;
}
@media (hover: hover) {
  .canvas :deep(.tile:hover .ring) {
    opacity: 1;
  }
}
.canvas :deep(.picked img) {
  transform: scale(0.86);
}
@media (prefers-reduced-motion: no-preference) {
  .selecting :deep(.tile img) {
    transition: transform 0.12s ease-out;
  }
}
.canvas :deep(.picked) {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.canvas :deep(.picked .ring),
.canvas :deep(.tick.on .ring) {
  background: var(--ch-brand);
}
.canvas :deep(.picked .ring)::after,
.canvas :deep(.tick.on .ring)::after {
  content: '';
  position: absolute;
  left: 6px;
  top: 2px;
  width: 6px;
  height: 11px;
  border: solid #fff;
  border-width: 0 2.5px 2.5px 0;
  transform: rotate(45deg);
}
.canvas :deep(.tick) {
  position: relative;
  margin-left: auto;
  width: 48px;
  height: 48px;
  border: 0;
  background: none;
  pointer-events: auto;
  cursor: pointer;
}
.canvas :deep(.tick[hidden]) {
  display: none;
}
.canvas :deep(.tick .ring) {
  top: 12px;
  right: 10px;
  opacity: 1;
  border-color: var(--ch-field);
  background: none;
}
.canvas :deep(.tick.on .ring) {
  border-color: var(--ch-brand);
}
</style>
