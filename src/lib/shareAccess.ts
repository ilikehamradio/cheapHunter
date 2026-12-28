/**
 * What the key in use may look at on your forecast server, for every screen that shows or hides something by it. The
 * server decides and refuses the rest (chforecast access.py); this only keeps buttons that would be refused off the
 * screen.
 *
 * Two kinds of share key. Standard (a hunting buddy): the forecast, and the season log or its photos when the owner
 * checked them. Privileged (a property's owner, one step below the admin): whatever the owner checked on a list. Neither
 * changes anything or opens Settings, so an "admin only" screen stays `role === 'admin'`, never this.
 */
import { apiGet, forecastServer, type ServerPairing } from './forecastServer';
import { normalizeFacing, normalizeFov } from './facing';
import { PHOTOS_NOTICE } from './serverPhotos';

type P = ServerPairing | null | undefined;
const now = () => forecastServer.pairing;

export const isPrivileged = (p: P = now()) => !!p && p.role === 'share' && p.tier === 'privileged';
const has = (p: P, scope: string) => !!p && (p.role === 'admin' || (Array.isArray(p.scopes) && p.scopes.includes(scope)));

/** A key made without the forecast (its owner unchecked it): nothing to ask the server for, and nothing wrong with the key. */
export const withoutForecast = (p: P = now()) => !!p && p.role === 'share' && Array.isArray(p.scopes) && !p.scopes.includes('forecast');
/** Every photo by date (/api/v1/gallery, /days, /{id}/thumb, /{id}/full). */
export const canSeeGallery = (p: P = now()) => has(p, 'gallery');
/** Save and Share in the Gallery (/{id}/clean, /{id}/original, POST /zip): never shown to a key without it. */
export const canSavePhotos = (p: P = now()) => has(p, 'gallery') && has(p, 'save');
/** Patterns: with the season log on a Standard key, a choice of its own on a Privileged one. */
export const canSeePatterns = (p: P = now()) => has(p, 'activity') && (!isPrivileged(p) || has(p, 'patterns'));
/** Where the cameras are, for a share key (the admin has them in Settings). */
export const canSeePlaces = (p: P = now()) => isPrivileged(p) && has(p, 'places');

/** Photos where a person or a vehicle was spotted: held back from every share key without this. */
export const canSeePeople = (p: P = now()) => has(p, 'people');

/** The server's notice for a key that may save photos (access.SAVE_NOTICE), word for word. */
export const SAVE_NOTICE =
  "Photos are shared with you for personal use only. Some states restrict using or sharing trail-camera photos for hunting: you're responsible for following your state's laws, and for who gets the photos you save. Don't pass this key on.";
/** The short line by Save and Share for a share key (access.SAVE_LINE), word for word. */
export const SAVE_LINE = "For personal use. Before you share a photo, check your state's regulations and other people's privacy.";

/** The notice a share key sees wherever photos are on screen; '' for the admin, and for a key without photos. */
export function photoNotice(p: P = now()): string {
  if (!p || p.role === 'admin') return '';
  if (canSavePhotos(p)) return SAVE_NOTICE;
  return has(p, 'photos') || has(p, 'gallery') ? PHOTOS_NOTICE : '';
}

/** One camera's place, as a Privileged key with Camera places gets it. */
export type CameraPlace = { camera: string; name: string; property: string; lat: number | null; lon: number | null; facing: number | null; fov: number | null };

/** Where this key's cameras are. Asked for when the list is on screen, and never kept on the device. */
export async function getCameraPlaces(): Promise<CameraPlace[]> {
  return cameraPlacesOf(await apiGet<unknown>('/properties'));
}
export function cameraPlacesOf(raw: unknown): CameraPlace[] {
  const coord = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null);
  const out: CameraPlace[] = [];
  for (const p of Array.isArray(raw) ? raw : [])
    for (const c of Array.isArray(p?.cameras) ? p.cameras : []) {
      if (typeof c?.camera !== 'string') continue;
      const lat = coord(c.lat, 90), lon = coord(c.lon, 180), placed = lat !== null && lon !== null;
      out.push({
        camera: c.camera, name: typeof c.name === 'string' && c.name ? c.name : c.camera, property: typeof p.name === 'string' ? p.name : '',
        lat: placed ? lat : null, lon: placed ? lon : null, facing: normalizeFacing(c.facing), fov: normalizeFov(c.fov),
      });
    }
  return out;
}
