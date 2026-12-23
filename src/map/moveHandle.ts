/**
 * Moving a spot by dragging an offset handle (the main map's selected spot, and the spot page's mini map share this):
 * a knob joined to the spot by a stem, so the finger on the knob never hides the spot's exact point (a crosshair).
 * Dragging the knob moves the spot by the same screen distance; the map itself never pans meanwhile.
 *
 * Pure parts (tested): where the knob sits (below the spot, else above, else to the side, so it stays on screen and
 * clear of the card), and the screen-pixel to longitude/latitude step (Web Mercator, 512 px tiles as MapLibre, any
 * bearing). The drag controller only needs the map's zoom and bearing (and its drag-pan to switch off).
 */

/** Stem length (spot centre to knob centre), knob size: the knob is big enough for a gloved thumb. */
export const STEM_PX = 76;
export const KNOB_PX = 56;

export type Side = 'below' | 'above' | 'left' | 'right';
/** The room the knob may use (pixels, in the map's container). */
export type Room = { top: number; bottom: number; left: number; right: number };

/**
 * Where the knob goes for a spot at (x, y): below if it fits above `room.bottom` (a card's top), else above, else to
 * whichever side has more room. Returns the side and the knob's centre.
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

/** Ground metres per screen pixel at a latitude and zoom (512 px tiles). */
export const metresPerPx = (lat: number, zoom: number) => (2 * Math.PI * R * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** zoom);

/** What the drag needs from a map (MapLibre's Map has all of it; the mini map has no drag-pan to stop). */
export type DragMap = { getZoom(): number; getBearing(): number; dragPan?: { disable(): void; enable(): void; isEnabled(): boolean } };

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
}) {
  let drag: { pointer: number; start: [number, number]; from: [number, number]; pan: boolean } | null = null;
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
    drag = { pointer: e.pointerId, start: [e.clientX, e.clientY], from: opts.pos(), pan };
    opts.onStart?.();
  }
  function move(e: PointerEvent) {
    stop(e);
    const m = opts.map();
    if (!drag || !m || e.pointerId !== drag.pointer) return;
    opts.setPos(unprojectOffset(drag.from, e.clientX - drag.start[0], e.clientY - drag.start[1], m.getZoom(), m.getBearing()));
  }
  function up(e: PointerEvent) {
    stop(e);
    if (!drag || e.pointerId !== drag.pointer) return;
    if (drag.pan) opts.map()?.dragPan?.enable();
    drag = null;
    opts.onEnd?.();
  }
  return { down, move, up, cancel: up, dragging: () => drag !== null };
}
