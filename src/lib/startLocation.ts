/**
 * Center the map on the user when the app starts.
 *
 * 1. Use the phone's last known fix right away (instant, works offline).
 * 2. Then ask for a fresh fix and move again only if it's meaningfully different.
 * Never moves the map once the user has panned/zoomed it themselves, and quietly
 * does nothing without permission or a fix (the map keeps its last saved view).
 */
import { distanceM } from './geo';
import { currentFix, ensureLocationPermission, lastKnownFix } from './platform/location';

export const LAUNCH_ZOOM = 15;
/** Don't re-center for a fresh fix closer than this to the first one. */
const REFINE_MIN_M = 150;
/** Last-known fixes older than this are ignored (you've probably moved). */
const MAX_LAST_KNOWN_AGE_MS = 6 * 3600e3;

export type LaunchLocateResult = 'denied' | 'no-fix' | 'user-moved' | 'centered';

export async function locateOnLaunch(opts: {
  /** Move the camera. `refine` = a later, better fix replacing the first one. */
  onFix: (lonLat: [number, number], refine: boolean) => void;
  /** True once the user has moved the map; we then stop moving it. */
  userMoved: () => boolean;
  freshTimeoutMs?: number;
}): Promise<LaunchLocateResult> {
  if (!(await ensureLocationPermission())) return 'denied';

  let first: [number, number] | null = null;
  const last = await lastKnownFix(MAX_LAST_KNOWN_AGE_MS);
  if (last && !opts.userMoved()) {
    first = [last.lon, last.lat];
    opts.onFix(first, false);
  }

  const fresh = await Promise.race([
    currentFix(false, opts.freshTimeoutMs ?? 15000),
    new Promise<null>((r) => setTimeout(() => r(null), opts.freshTimeoutMs ?? 15000)),
  ]);
  if (opts.userMoved()) return first ? 'centered' : 'user-moved';
  if (fresh) {
    const p: [number, number] = [fresh.lon, fresh.lat];
    if (!first || distanceM(first, p) > REFINE_MIN_M) {
      opts.onFix(p, !!first);
      first = p;
    }
  }
  return first ? 'centered' : 'no-fix';
}
