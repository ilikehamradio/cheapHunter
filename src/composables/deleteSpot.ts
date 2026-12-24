/**
 * Delete a spot the same way everywhere (the map's spot card, the Spots list's More menu, the spot page): ask
 * "Delete <name>?", take it off at once, and offer Undo in the snackbar for a few seconds. Undo puts it back exactly as
 * it was (same id, photos, facing, link). Its photo files are only deleted once Undo is gone.
 */
import { mapBus } from '../lib/mapBus';
import { deleteWaypointPhotos, insertWaypoint, removeWaypointKeepPhotos, type Waypoint } from '../lib/markups';
import { confirmDialog, presentToast } from './dialogs';

/** How long Undo is offered (ms). */
export const UNDO_MS = 6000;

export type DeleteResult = 'kept' | 'deleted' | 'undone';

/**
 * `onGone` runs once the spot is off (refresh a list); `onBack` once Undo put it back. The map re-reads its spots on
 * its own (mapBus.bumpMarkups). Resolves when the snackbar is gone: 'kept' (Cancel), 'deleted' or 'undone'.
 */
export async function deleteSpotWithUndo(
  w: Pick<Waypoint, 'id' | 'name'>,
  hooks: { onGone?: () => void | Promise<void>; onBack?: (w: Waypoint) => void | Promise<void> } = {},
): Promise<DeleteResult> {
  const name = w.name.trim() || 'this spot';
  if (!(await confirmDialog(`Delete ${name}?`, 'It goes from this phone, with its photos.', 'Delete', true))) return 'kept';
  const gone = await removeWaypointKeepPhotos(w.id);
  if (!gone) return 'kept';
  mapBus.bumpMarkups();
  await hooks.onGone?.();
  const t = await presentToast({ message: `Deleted ${name}`, duration: UNDO_MS, buttons: [{ text: 'Undo', role: 'undo' }] });
  const { role } = await t.onDidDismiss();
  if (role === 'undo') {
    await insertWaypoint(gone);
    mapBus.bumpMarkups();
    await hooks.onBack?.(gone);
    return 'undone';
  }
  await deleteWaypointPhotos(gone);
  return 'deleted';
}
