/**
 * Moving a spot by dragging an offset handle (the main map's selected spot, and the spot page's mini map share this):
 * a knob joined to the spot by a stem, so the finger on the knob never hides the spot's exact point (a crosshair).
 * Dragging the knob moves the spot by the same screen distance; the map itself never pans meanwhile.
 *
 * Pure parts (tested): where the knob sits (below the spot, else above, else to the side, so it stays on screen and
 * clear of the card), and the screen-pixel to longitude/latitude step (Web Mercator, 512 px tiles as MapLibre, any
 * bearing). The drag controller only needs the map's zoom and bearing (and its drag-pan to switch off).
 *
 * Auto-pan: with the knob held near an edge of the usable map (`room`), the map scrolls that way, faster the deeper
 * into the edge zone, and the spot keeps its offset under the finger (the scroll counts as travel).
 */

/** Stem length (spot center to knob center), knob size: the knob is big enough for a gloved thumb. */
/**
 * Moving a spot zooms to this (main map and the spot page's small map): about half a meter a pixel, so a fine step
 * is well under a meter. No closer: the USGS tiles stop at level 16, and past one more level of enlargement the topo
 * blurs into a blank sheet.
 */
export const MOVE_ZOOM = 17;

export const STEM_PX = 76;
export const KNOB_PX = 56;

export type Side = 'below' | 'above' | 'left' | 'right';
/** The room the knob may use (pixels, in the map's container). */
export type Room = { top: number; bottom: number; left: number; right: number };

/**
 * Where the knob goes for a spot at (x, y): below if it fits above `room.bottom` (a card's top), else above, else to
 * whichever side has more room. Returns the side and the knob's center.
 */
export function placeKnob(x: number, y: number, room: Room, stem = STEM_PX, knob = KNOB_PX): { side: Side; knob: [number, number] } {
  const half = knob / 2 + 4;
  let side: Side;
  if (y + stem + half <= room.bottom) side = 'below';
  else if (y - stem - half >= room.top) side = 'above';
  else side = x - room.left > room.right - x ? 'left' : 'right';
  const k: [number, number] =
    side === 'below' ? [x, y + stem] : side === 'above' ? [x, y - stem] : side === 'left' ? [x - stem, y] : [x + stem, y];
  return { side, knob: k };
}

const R = 6378137;
const TILE = 512;

/**
 * The point `dx`, `dy` screen pixels from `origin` ([lon, lat]) on a map at `zoom` turned by `bearing` degrees (screen
 * up points that way). Web Mercator, as MapLibre draws (512 px tiles, no pitch).
 */
export function unprojectOffset(origin: [number, number], dx: number, dy: number, zoom: number, bearing = 0): [number, number] {
  const b = (bearing * Math.PI) / 180;
  // the screen step in world pixels (x east, y south)
  const wx = dx * Math.cos(b) - dy * Math.sin(b);
  const wy = dx * Math.sin(b) + dy * Math.cos(b);
  const world = TILE * 2 ** zoom;
  const [lon, lat] = origin;
  const x = ((lon + 180) / 360) * world + wx;
  const phi = (lat * Math.PI) / 180;
  const y = (0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI)) * world + wy;
  const lon2 = (x / world) * 360 - 180;
  const lat2 = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world))) * 180) / Math.PI;
  return [Math.round(lon2 * 1e7) / 1e7, Math.round(lat2 * 1e7) / 1e7];
}

/** Ground meters per screen pixel at a latitude and zoom (512 px tiles). */
export const metresPerPx = (lat: number, zoom: number) => (2 * Math.PI * R * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** zoom);

/** Auto-pan: the edge zone's depth (px), and the scroll speed from just inside it to its far edge (px a second). */
export const EDGE_PX = 48;
export const PAN_MIN = 40;
export const PAN_MAX = 300;

/**
 * The auto-pan velocity (screen px a second, [x, y]; positive: toward the right / bottom edge) for the knob at (x, y)
 * in `room`: zero outside the edge zones; inside one, from PAN_MIN at its inner border to PAN_MAX at (or past) the
 * edge itself. Corners pan both ways.
 */
export function edgeVelocity(x: number, y: number, room: Room, zone = EDGE_PX, min = PAN_MIN, max = PAN_MAX): [number, number] {
  const speed = (gap: number) => {
    if (gap > zone) return 0;
    const depth = Math.min(1, (zone - gap) / zone); // 0 at the zone's inner border, 1 at the edge or beyond
    return min + (max - min) * depth;
  };
  const vx = x - room.left < room.right - x ? -speed(x - room.left) : speed(room.right - x);
  const vy = y - room.top < room.bottom - y ? -speed(y - room.top) : speed(room.bottom - y);
  return [vx, vy];
}

/** What the drag needs from a map (MapLibre's Map has all of it; the mini map has no drag-pan to stop). */
export type DragMap = {
  getZoom(): number;
  getBearing(): number;
  dragPan?: { disable(): void; enable(): void; isEnabled(): boolean };
  /** For auto-pan: where the map is on screen, and scrolling it by screen pixels at once. */
  getContainer?(): { getBoundingClientRect(): { left: number; top: number } };
  panBy?(offset: [number, number], options?: { animate?: boolean }): unknown;
};

/**
 * Pointer handlers for the knob. Each event is kept from the map (stopPropagation); while dragging, the map's
 * drag-pan is off (back on after, if it was on), so only the spot moves. `setPos` gets the new [lon, lat] on every
 * move: the start position plus the pointer's travel, so the knob keeps its offset from the spot.
 */
export function knobDrag(opts: {
  map: () => DragMap | null;
  pos: () => [number, number];
  setPos: (c: [number, number]) => void;
  onStart?: () => void;
  onEnd?: () => void;
  /** The usable map for auto-pan (container px); none: no auto-pan. */
  room?: () => Room | null;
  /** The spot's place relative to the knob (screen px): auto-pan starts when either nears an edge, so the spot stays in view. */
  spotOffset?: () => [number, number];
  /** Frame clock (tests pass their own). */
  raf?: (cb: (t: number) => void) => number;
  cancelRaf?: (id: number) => void;
}) {
  const raf = opts.raf ?? ((cb: (t: number) => void) => requestAnimationFrame(cb));
  const cancelRaf = opts.cancelRaf ?? ((id: number) => cancelAnimationFrame(id));
  let drag: {
    pointer: number;
    start: [number, number];
    from: [number, number];
    pan: boolean;
    /** The pointer now, and how far auto-pan has scrolled the map (screen px) since the start. */
    at: [number, number];
    scrolled: [number, number];
    velocity: [number, number];
    frame: number | null;
    last: number | null;
  } | null = null;
  /** The spot: its start plus the finger's travel plus the map's scroll, so it stays under the knob's offset. */
  function place() {
    const m = opts.map();
    if (!drag || !m) return;
    const dx = drag.at[0] - drag.start[0] + drag.scrolled[0];
    const dy = drag.at[1] - drag.start[1] + drag.scrolled[1];
    opts.setPos(unprojectOffset(drag.from, dx, dy, m.getZoom(), m.getBearing()));
  }
  /** One auto-pan frame: scroll by velocity × the real time since the last frame (no drift with frame rate). */
  function frame(t: number) {
    const m = opts.map();
    if (!drag || !m?.panBy) return;
    drag.frame = null;
    const [vx, vy] = drag.velocity;
    if (!vx && !vy) {
      drag.last = null;
      return;
    }
    if (drag.last !== null) {
      const dt = Math.min(0.1, (t - drag.last) / 1000); // a stalled frame (app in the background) doesn't jump
      const step: [number, number] = [vx * dt, vy * dt];
      m.panBy(step, { animate: false });
      drag.scrolled = [drag.scrolled[0] + step[0], drag.scrolled[1] + step[1]];
      place();
    }
    drag.last = t;
    drag.frame = raf(frame);
  }
  function steer() {
    const m = opts.map();
    const room = opts.room?.();
    if (!drag || !m?.panBy || !room) return;
    const box = m.getContainer?.().getBoundingClientRect() ?? { left: 0, top: 0 };
    const kx = drag.at[0] - box.left;
    const ky = drag.at[1] - box.top;
    const [ox, oy] = opts.spotOffset?.() ?? [0, 0];
    const vk = edgeVelocity(kx, ky, room);
    const vs = edgeVelocity(kx + ox, ky + oy, room);
    // the knob or the spot, whichever is deeper into an edge zone
    const v: [number, number] = [Math.abs(vs[0]) > Math.abs(vk[0]) ? vs[0] : vk[0], Math.abs(vs[1]) > Math.abs(vk[1]) ? vs[1] : vk[1]];
    // only toward where the finger went: a knob that starts near an edge doesn't set the map off by itself
    const toward = (vel: number, travel: number) => (vel !== 0 && Math.sign(vel) === Math.sign(travel) && Math.abs(travel) > 4 ? vel : 0);
    drag.velocity = [toward(v[0], drag.at[0] - drag.start[0]), toward(v[1], drag.at[1] - drag.start[1])];
    const going = drag.velocity[0] !== 0 || drag.velocity[1] !== 0;
    if (going && drag.frame === null) drag.frame = raf(frame);
    if (!going && drag.frame !== null) {
      cancelRaf(drag.frame);
      drag.frame = null;
      drag.last = null;
    }
  }
  const stop = (e: Event) => {
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
  };
  function down(e: PointerEvent) {
    stop(e);
    const m = opts.map();
    if (!m || drag) return;
    (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
    const pan = !!m.dragPan?.isEnabled();
    if (pan) m.dragPan!.disable();
    drag = {
      pointer: e.pointerId, start: [e.clientX, e.clientY], from: opts.pos(), pan,
      at: [e.clientX, e.clientY], scrolled: [0, 0], velocity: [0, 0], frame: null, last: null,
    };
    opts.onStart?.();
  }
  function move(e: PointerEvent) {
    stop(e);
    const m = opts.map();
    if (!drag || !m || e.pointerId !== drag.pointer) return;
    drag.at = [e.clientX, e.clientY];
    place();
    steer();
  }
  function up(e: PointerEvent) {
    stop(e);
    if (!drag || e.pointerId !== drag.pointer) return;
    if (drag.frame !== null) cancelRaf(drag.frame);
    if (drag.pan) opts.map()?.dragPan?.enable();
    drag = null;
    opts.onEnd?.();
  }
  return { down, move, up, cancel: up, dragging: () => drag !== null, panning: () => !!drag && drag.frame !== null };
}

/**
 * Which side of the knob its "moved 12 ft" chip goes: away from the spot when the knob is beside it; else toward the
 * middle of the room, so near the map buttons on the right it reads leftward and never runs under their labels.
 */
export function chipSide(knobX: number, side: Side, room: Room): 'left' | 'right' {
  if (side === 'left' || side === 'right') return side;
  return knobX > (room.left + room.right) / 2 ? 'left' : 'right';
}
