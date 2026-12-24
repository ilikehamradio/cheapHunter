/**
 * Linking a Trail Camera spot to a camera on your own CheapHunter Forecast server. All optional: with no server
 * paired none of this shows, and spots work as before.
 *
 * The link is the camera id and which server it is on (serverCacheId: the address without the scheme), kept on the
 * spot on this phone only. It is never in the spot's share sheet (spotShare.ts), and nothing from the server (odds,
 * sightings, photos) is saved with the spot: the panel fetches it when the spot is open.
 *
 * Only the admin access key gets a camera's location and facing (forecastServer.normalizeProperties), so the GPS
 * suggestions and "Save to the server" are admin-only. Nothing is ever written to the server without a confirm.
 */
import { distanceM } from './geo';
import { camerasIn, serverCacheId, type CameraChoice, type ServerCamera, type ServerPairing, type ServerProperty } from './forecastServer';
import type { Waypoint } from './markups';

/** A suggested link is offered within this distance of a camera's location on the server. */
export const SUGGEST_WITHIN_M = 50;

export const serverIdOf = (p: Pick<ServerPairing, 'url'>) => serverCacheId(p.url);

export type LinkState =
  /** Not a camera spot, or no server paired: nothing to show. */
  | 'none'
  /** A camera spot, a server paired, no link yet. */
  | 'unlinked'
  /** Linked to a camera on the paired server. */
  | 'linked'
  /** Linked to a camera on another server (a restored backup, or a server paired since). */
  | 'other-server';

export function linkState(w: Pick<Waypoint, 'icon' | 'serverCamera' | 'serverId'>, p: ServerPairing | null | undefined): LinkState {
  if (w.icon !== 'camera') return 'none';
  if (w.serverCamera && w.serverId) return p && w.serverId === serverIdOf(p) ? 'linked' : 'other-server';
  return p ? 'unlinked' : 'none';
}

export type CameraWithPlace = CameraChoice & Pick<ServerCamera, 'lat' | 'lon' | 'facing' | 'fov'>;

/** Every camera the key can see, with its location and facing when the server gave them (admin only). */
export function camerasWithPlace(props: ServerProperty[] | null | undefined): CameraWithPlace[] {
  const by = new Map<string, ServerCamera>();
  for (const p of props ?? []) for (const c of p.cameras) by.set(c.camera, c);
  return camerasIn(props).map((c) => {
    const s = by.get(c.camera);
    return { ...c, lat: s?.lat ?? null, lon: s?.lon ?? null, facing: s?.facing, fov: s?.fov };
  });
}

export const hasPlace = (c: Pick<ServerCamera, 'lat' | 'lon'>): c is { lat: number; lon: number } =>
  typeof c.lat === 'number' && typeof c.lon === 'number';

/** The camera's distance from the spot in meters, or null when the server gave no location. */
export const cameraDistance = (w: Pick<Waypoint, 'lat' | 'lon'>, c: Pick<ServerCamera, 'lat' | 'lon'>) =>
  hasPlace(c) ? distanceM([w.lon, w.lat], [c.lon, c.lat]) : null;

/**
 * The camera to suggest linking a spot to: the nearest with a location within SUGGEST_WITHIN_M, but only when that's
 * clear-cut (no second camera nearly as close) and no other spot is linked to it already. Otherwise null.
 */
export function suggestLink(
  w: Pick<Waypoint, 'id' | 'lat' | 'lon'>,
  cams: CameraWithPlace[],
  linkedElsewhere: Set<string> = new Set(),
): { camera: CameraWithPlace; meters: number } | null {
  const near = cams
    .filter((c) => !linkedElsewhere.has(c.camera))
    .map((c) => ({ camera: c, meters: cameraDistance(w, c) }))
    .filter((x): x is { camera: CameraWithPlace; meters: number } => x.meters !== null && x.meters <= SUGGEST_WITHIN_M)
    .sort((a, b) => a.meters - b.meters);
  if (!near.length) return null;
  // two cameras about as close (within 15 m of each other's distance): not clear which one this spot is
  if (near.length > 1 && near[1].meters - near[0].meters < 15) return null;
  return near[0];
}

/** Camera ids already linked to a spot on this server (other than `exceptSpot`). */
export function linkedCameras(spots: Pick<Waypoint, 'id' | 'serverCamera' | 'serverId'>[], p: ServerPairing, exceptSpot?: string): Set<string> {
  const id = serverIdOf(p);
  return new Set(spots.filter((s) => s.id !== exceptSpot && s.serverId === id && s.serverCamera).map((s) => s.serverCamera!));
}

/**
 * Cameras with a location on the server and no spot linked to them yet: "Add a spot for this camera". A camera with a
 * Trail Camera spot within SUGGEST_WITHIN_M is left out too: that spot is offered the link instead.
 */
export function camerasWithoutSpot(
  cams: CameraWithPlace[],
  linked: Set<string>,
  spots: Pick<Waypoint, 'icon' | 'lat' | 'lon'>[] = [],
): (CameraWithPlace & { lat: number; lon: number })[] {
  const camSpots = spots.filter((s) => s.icon === 'camera');
  return cams.filter(
    (c): c is CameraWithPlace & { lat: number; lon: number } =>
      hasPlace(c) && !linked.has(c.camera) && !camSpots.some((s) => (cameraDistance(s, c) ?? Infinity) <= SUGGEST_WITHIN_M),
  );
}

/** How the spot's location and facing compare with the server's copy (admin only). */
export function placeDiff(w: Pick<Waypoint, 'lat' | 'lon' | 'facing'> & { fov?: number | null }, c: Pick<ServerCamera, 'lat' | 'lon' | 'facing' | 'fov'>) {
  const meters = cameraDistance(w, c);
  const facingKnown = c.facing !== undefined;
  return {
    /** The server has no location for the camera. */
    serverHasNoPlace: meters === null,
    /** Over 3 m apart (GPS noise and rounding aside). */
    moved: meters !== null && meters > 3,
    meters,
    /** The server keeps a facing and it differs from the spot's. */
    facingDiffers: facingKnown && (c.facing ?? null) !== (w.facing ?? null),
    facingKnown,
    /** The server keeps a field of view and it differs from the spot's own (null: the type's default). */
    fovDiffers: c.fov !== undefined && (c.fov ?? null) !== (w.fov ?? null),
    fovKnown: c.fov !== undefined,
  };
}

/** The new-spot address for a camera on the server: its location, name and facing, and the link to it. */
export function newSpotQuery(c: CameraWithPlace & { lat: number; lon: number }): Record<string, string> {
  const q: Record<string, string> = { lon: String(c.lon), lat: String(c.lat), name: c.name, type: 'camera', camera: c.camera };
  if (typeof c.facing === 'number') q.facing = String(c.facing);
  if (typeof c.facing === 'number' && typeof c.fov === 'number') q.fov = String(c.fov);
  return q;
}
