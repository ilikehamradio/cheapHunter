/**
 * Quick edit on the selected spot's card ("Adjust"): its name, facing and field of view, without opening the spot page.
 *
 * - While the panel is open the main map draws the spot's cone and label from the values being edited (previewSpots),
 *   so the cone turns and widens live as the sliders move and the label follows the name as it's typed.
 * - Save writes them to the spot on this phone (the same row the spot page saves); Cancel, Android back, closing
 *   the card or a tap on empty map with nothing changed put the old cone back. A tap on empty map with changes asks
 *   first (see MapPage), so nothing is lost without a word.
 * - A spot linked to a camera on the forecast server is changed on the phone only; sending it to the server stays an
 *   explicit step on the spot page (serverNote says so when the copies now differ). Renaming the spot never renames
 *   the server's camera.
 */
import { reactive } from 'vue';
import { normalizeFacing, normalizeFov } from './facing';
import { mapBus } from './mapBus';
import { getWaypoint, spotNameOk, updateWaypoint, type Waypoint } from './markups';
import type { ServerCamera } from './forecastServer';

export type Aim = { facing: number | null; fov: number | null };
type Editing = Aim & { id: string; name: string; was: Aim & { name: string } };

export const spotAdjust = reactive({
  /** The spot being adjusted, with the values as edited and as they were; null: the panel is closed. */
  editing: null as Editing | null,
  open(w: Pick<Waypoint, 'id' | 'name' | 'facing' | 'fov'>) {
    const was = { name: w.name, facing: normalizeFacing(w.facing), fov: normalizeFov(w.fov) };
    spotAdjust.editing = { id: w.id, ...was, was };
  },
  setName(v: string) {
    if (spotAdjust.editing) spotAdjust.editing.name = v;
  },
  setFacing(v: number | null) {
    if (spotAdjust.editing) spotAdjust.editing.facing = normalizeFacing(v);
  },
  setFov(v: number | null) {
    if (spotAdjust.editing) spotAdjust.editing.fov = normalizeFov(v);
  },
  /** Close the panel without saving: the old values (and cone) come back. */
  cancel() {
    spotAdjust.editing = null;
  },
});

/**
 * The values differ from the spot's saved ones (a cleared facing counts; the fov only matters with a facing; the name
 * as it would be saved, without spaces at the ends).
 */
export function adjustChanged(e: Editing | null = spotAdjust.editing): boolean {
  if (!e) return false;
  return e.name.trim() !== e.was.name || e.facing !== e.was.facing || (e.facing !== null && e.fov !== e.was.fov);
}

/** What Save would write is allowed: a name that isn't empty or only spaces (the spot page's rule). */
export const adjustValid = (e: Editing | null = spotAdjust.editing) => !!e && spotNameOk(e.name);

/**
 * Save the edited name, facing and field of view to the spot on this phone, re-reading the spot first so nothing else
 * on it is overwritten. Returns the saved spot and what it was before, or null (nothing open, a blank name: the panel
 * stays open; or the spot is gone).
 */
export async function saveAdjust(): Promise<{ saved: Waypoint; was: Aim } | null> {
  const e = spotAdjust.editing;
  if (!e || !adjustValid(e)) return null;
  const w = await getWaypoint(e.id);
  spotAdjust.editing = null;
  if (!w) return null;
  const saved = { ...w, name: e.name.trim(), facing: e.facing, fov: e.fov };
  await updateWaypoint(saved);
  mapBus.bumpData();
  return { saved, was: e.was };
}

/** The spots as drawn: the one being adjusted takes the values being edited (live preview of its cone). */
export function previewSpots<T extends { id: string; facing: number | null; fov: number | null }>(spots: T[], e: Editing | null = spotAdjust.editing): T[] {
  if (!e) return spots;
  return spots.map((s) => (s.id === e.id ? { ...s, facing: e.facing, fov: e.fov } : s));
}

/** The name the map shows for a spot: the one being typed while it's adjusted (blank: the saved one). */
export function previewName(id: string, saved: string, e: Editing | null = spotAdjust.editing): string {
  return e && e.id === id && spotNameOk(e.name) ? e.name.trim() : saved;
}

/**
 * After a quick save on a spot linked to a forecast camera (admin key: the only key that can send it): the note to
 * show, or null. Shown when the server's copy (the last list it sent, kept on the phone) now differs, or, with no
 * copy to compare, when the values changed. Nothing is sent: that's "Save to the server" on the spot page.
 */
export function serverNote(linkedAsAdmin: boolean, saved: Aim, was: Aim, cam?: Pick<ServerCamera, 'facing' | 'fov'> | null): string | null {
  if (!linkedAsAdmin) return null;
  let differs: boolean;
  if (cam && cam.facing !== undefined) {
    differs = (cam.facing ?? null) !== saved.facing || (cam.fov !== undefined && (cam.fov ?? null) !== saved.fov);
  } else differs = saved.facing !== was.facing || (saved.facing !== null && saved.fov !== was.fov);
  return differs ? 'Saved on this phone. Send to your server from Edit.' : null;
}
