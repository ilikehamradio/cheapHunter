/**
 * Sharing a spot (waypoint): you pick what goes out, from what the spot actually has. Photos are
 * re-drawn before they're sent, which leaves out their hidden data (GPS position, camera, times).
 * Nothing is sent by the app itself: it all goes through the phone's share sheet.
 *
 * Game and subtype (Harvest / Sighting) are offered like the type, checked. Harvest details
 * (time taken, weapon, antler points, weight) are personal: offered only when the spot has them, and unchecked.
 *
 * Only the spot's own fields are ever offered. A Trail Camera spot's link to a forecast-server camera, and anything
 * from that server (odds, sightings, photos), are never part of a share: several states restrict sharing
 * trail-camera images and game sightings (the app's legal rule 7). The spot's own photos are the ones you took.
 */
import { coordLines } from './coordPhoto';
import { facingSummary } from './facing';
import { cleanGame, gameSummary, harvestSummary } from './game';
import type { CoordFormat } from './geo';
import { iconFor, type Waypoint } from './markups';
import { readBytes } from './platform/files';

export type ShareItem = 'name' | 'type' | 'game' | 'harvest' | 'coords' | 'facing' | 'notes' | 'date' | 'photos';

/** The checklist for one spot: only things it has, all checked except the harvest details. */
export function shareChoices(w: Waypoint): { label: string; value: ShareItem; checked?: boolean }[] {
  const out: { label: string; value: ShareItem; checked?: boolean }[] = [];
  if (w.name.trim()) out.push({ label: `Name: ${w.name.trim()}`, value: 'name' });
  out.push({ label: `Type: ${iconFor(w.icon).label}`, value: 'type' });
  const g = cleanGame(w.icon, w); // the editor may still hold values the current type doesn't use
  const game = gameSummary(g);
  if (game) out.push({ label: `Game: ${game}`, value: 'game' });
  const harvest = harvestSummary(g);
  if (harvest) out.push({ label: `Harvest details: ${harvest}`, value: 'harvest', checked: false });
  out.push({ label: 'Coordinates and a map link', value: 'coords' });
  if (w.facing !== null && w.facing !== undefined) out.push({ label: `Facing: ${facingSummary(w.icon, w.facing, w.fov)}`, value: 'facing' });
  if (w.notes?.trim()) out.push({ label: 'Notes', value: 'notes' });
  out.push({ label: `Date marked: ${new Date(w.created).toLocaleDateString()}`, value: 'date' });
  if (w.photos.length) out.push({ label: w.photos.length === 1 ? 'Photo' : `${w.photos.length} photos`, value: 'photos' });
  return out;
}

/** Plain-text note shown above the checklist. */
export function shareWarning(w: Waypoint): string {
  const photos = w.photos.length
    ? 'Photos are sent without their hidden location and camera data. '
    : '';
  const cam =
    w.icon === 'camera' && w.photos.length
      ? 'Some states restrict sharing trail-camera images or game locations, especially during the season. '
      : 'Some states restrict sharing game locations during the season. ';
  const linked = w.serverCamera ? 'Forecast-server data and the camera link are never shared. ' : '';
  return `${photos}${cam}${linked}Check your state's regulations.`;
}

export function shareText(w: Waypoint, include: ShareItem[], fmt: CoordFormat): string {
  const has = (i: ShareItem) => include.includes(i);
  const g = cleanGame(w.icon, w);
  const lines: string[] = [];
  if (has('name') && w.name.trim()) lines.push(w.name.trim());
  if (has('type')) lines.push(iconFor(w.icon).label);
  if (has('game') && gameSummary(g)) lines.push(gameSummary(g));
  if (has('harvest') && harvestSummary(g)) lines.push(harvestSummary(g));
  if (has('coords')) lines.push(coordLines(w.lon, w.lat, fmt).text);
  if (has('facing') && facingSummary(w.icon, w.facing, w.fov)) lines.push(`Facing ${facingSummary(w.icon, w.facing, w.fov)} (from true north)`);
  if (has('notes') && w.notes?.trim()) lines.push(w.notes.trim());
  if (has('date')) lines.push(`Marked ${new Date(w.created).toLocaleDateString([], { dateStyle: 'medium' })}`);
  return lines.join('\n');
}

/** Re-draw a photo as a fresh JPEG: no EXIF (location, camera, times), at most 2400 px. */
export async function cleanPhoto(img: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(img, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not prepare the photo'))), 'image/jpeg', 0.85));
}

/** The spot's photos, cleaned, named for sharing (after the spot only when its name is shared). Missing files are skipped. */
export async function sharePhotos(w: Waypoint, withName: boolean): Promise<{ blob: Blob; filename: string }[]> {
  const out: { blob: Blob; filename: string }[] = [];
  const base = ((withName && w.name.trim()) || 'spot').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'spot';
  for (const [i, p] of w.photos.entries()) {
    const buf = await readBytes(p);
    if (!buf) continue;
    out.push({ blob: await cleanPhoto(new Blob([buf], { type: 'image/jpeg' })), filename: `${base}-${i + 1}.jpg` });
  }
  return out;
}
