/**
 * Whether the main map can get its pictures (basemap tiles), for the "Offline" pill on the map: the phone says it has
 * no connection, or tiles keep failing with none loading (connected, but no internet). Downloaded areas still show
 * either way, and land data stays on the phone; the pill only says why the rest of the map is blank.
 */
import { reactive } from 'vue';

/** Tiles failing in a row (none loading in between) before the map is called offline though the phone says it's connected. */
export const TILE_FAILS_OFFLINE = 4;

export const mapNet = reactive({
  /** The phone's own idea (navigator.onLine): false in airplane mode or with no network at all. */
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  /** Basemap tiles that failed since the last one that loaded. */
  tileFails: 0,
});

let listening = false;
/** Follow the phone's online and offline events (once for the app). */
export function watchConnection() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('online', () => {
    mapNet.online = true;
    mapNet.tileFails = 0;
  });
  window.addEventListener('offline', () => (mapNet.online = false));
}

/** A basemap tile loaded (true) or failed (false). */
export function tileResult(ok: boolean) {
  mapNet.tileFails = ok ? 0 : mapNet.tileFails + 1;
}

/** What the pill says: null (online, tiles loading), 'offline' (no connection) or 'tiles' (tiles keep failing). */
export function offlineState(s: { online: boolean; tileFails: number } = mapNet): 'offline' | 'tiles' | null {
  if (!s.online) return 'offline';
  return s.tileFails >= TILE_FAILS_OFFLINE ? 'tiles' : null;
}

export const OFFLINE_TEXT = { offline: 'Offline · downloaded areas only', tiles: 'No map signal · downloaded areas only' } as const;

/**
 * The offline-area estimate in plain words and the user's units: the area (acres, or square miles past 640 acres;
 * hectares or km² in metric) and the download size. Tile counts mean nothing to a hunter, so they're left out.
 */
export function offlineEstimateText(km2: number, mb: number, units: 'imperial' | 'metric'): string {
  const round = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US'));
  let area: string;
  if (units === 'metric') area = km2 < 1 ? `${round(km2 * 100)} ha` : `${round(km2)} km²`;
  else {
    const acres = km2 * 247.105;
    area = acres < 640 ? `${round(acres)} acres` : `${round(km2 / 2.58999)} sq mi`;
  }
  return `About ${area} · about ${round(mb)} MB, plus land data`;
}
