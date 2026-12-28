/** The photos picked under "the same thing" (SameOffer.vue) are cleared behind the closed panel; a message has Undo. */
import { whyNotSaved } from '../lib/fixAnimal';
import { clearSame, undoClear, type SamePhoto } from '../lib/sameThing';
import { presentToast, toast } from './dialogs';

/** changed: photos were cleared, or put back: what's on the screen is old. */
export async function clearThings(xs: SamePhoto[], changed: () => void) {
  const r = await clearSame(xs);
  if (r.error) void toast(`Couldn’t clear ${r.photos ? 'all of them' : 'the photos'}: ${whyNotSaved(r.error)}`, 5000);
  if (!r.photos) return;
  changed();
  const n = `${r.photos} ${r.photos === 1 ? 'photo' : 'photos'}`;
  const t = await presentToast({
    message: `${n} cleared. ${r.photos === 1 ? 'It doesn’t' : 'They don’t'} count as an animal any more.`,
    duration: 8000,
    ...(r.batches.length ? { buttons: [{ text: 'Undo', role: 'undo' }] } : {}),
  });
  if ((await t.onDidDismiss()).role !== 'undo') return;
  try {
    await undoClear(r.batches);
    void toast(`${n} count again.`);
  } catch (e) {
    void toast(`Couldn’t undo: ${whyNotSaved(e)}`, 5000);
  }
  changed();
}
