/**
 * The map draws with WebGL. A phone can take the map's drawing surface away while the app is in the background (the
 * "WebGL context" is lost); MapLibre keeps the map and redraws it when the browser gives the surface back. If it never
 * comes back, the map would stay blank. So, on each return to the app and whenever the map screen shows:
 *  - a map that still has its surface is simply redrawn;
 *  - a lost surface is asked back (WEBGL_lose_context.restoreContext, which works when the browser allows it);
 *  - if it is still lost a few seconds later while the map is on screen, `giveUp` runs (MapPage reloads the app,
 *    once per session: the map and everything saved come back, rather than a blank map).
 */
import type { Map as MlMap } from 'maplibre-gl';

export const RESTORE_WAIT_MS = 3000;

type Gl = WebGLRenderingContext | WebGL2RenderingContext;
type LoseExt = { restoreContext(): void; loseContext(): void } | null;

export type GlWatch = {
  /** True while the map's surface is lost. */
  readonly lost: boolean;
  /** Back in the app, or the map screen shows: redraw, or get the surface back. */
  check(): void;
  stop(): void;
};

function glOf(map: MlMap): Gl | null {
  const canvas = map.getCanvas?.();
  if (!canvas) return null;
  // the context MapLibre already made (asking again returns the same one)
  return ((canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as Gl | null) ?? null;
}

export function watchMapContext(
  map: MlMap,
  opts: { onScreen: () => boolean; giveUp: () => void; waitMs?: number; setTimer?: typeof setTimeout; clearTimer?: typeof clearTimeout },
): GlWatch {
  const setT = opts.setTimer ?? setTimeout;
  const clearT = opts.clearTimer ?? clearTimeout;
  const wait = opts.waitMs ?? RESTORE_WAIT_MS;
  const canvas: HTMLCanvasElement | undefined = map.getCanvas?.();
  const gl = glOf(map);
  // taken while the surface is there: a lost context hands out no extensions
  let ext: LoseExt = null;
  try {
    ext = (gl?.getExtension('WEBGL_lose_context') as LoseExt) ?? null;
  } catch {
    ext = null;
  }
  let lost = !!gl?.isContextLost?.();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const clear = () => {
    if (timer) clearT(timer);
    timer = null;
  };
  const onLost = () => {
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    clear();
    map.triggerRepaint();
  };
  canvas?.addEventListener('webglcontextlost', onLost);
  canvas?.addEventListener('webglcontextrestored', onRestored);

  function check() {
    if (stopped) return;
    lost = lost || !!gl?.isContextLost?.();
    if (!lost) {
      // under another screen the map is hidden: it measures and draws when its screen shows again
      if (opts.onScreen()) {
        map.resize();
        map.triggerRepaint();
      }
      return;
    }
    if (timer) return; // already waiting for it
    try {
      ext?.restoreContext();
    } catch {
      // not lost through the extension, or already being restored: the browser decides
    }
    timer = setT(() => {
      timer = null;
      if (stopped || !(lost || !!gl?.isContextLost?.())) return;
      if (opts.onScreen()) opts.giveUp();
      // not on screen: checked again when the map screen shows
    }, wait);
  }

  return {
    get lost() {
      return lost;
    },
    check,
    stop() {
      stopped = true;
      clear();
      canvas?.removeEventListener('webglcontextlost', onLost);
      canvas?.removeEventListener('webglcontextrestored', onRestored);
    },
  };
}

const RELOAD_KEY = 'ch-map-gl-reload';
/** Reload the app to get a fresh map, at most once per session (no reload loop on a phone that can't give WebGL back). */
export function reloadOnce(store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null, reload = () => location.reload()): boolean {
  try {
    if (store?.getItem(RELOAD_KEY)) return false;
    store?.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // no storage: still reload, this once
  }
  reload();
  return true;
}
