/** Share a spot: confirm what goes out, then hand it to the share sheet. */
import type { Waypoint } from '../lib/markups';
import { shareImages, shareText as shareTextOut } from '../lib/platform/share';
import { settings } from '../lib/settings';
import { shareChoices, sharePhotos, shareText, shareWarning } from '../lib/spotShare';
import { checklistDialog, showAlert, toast } from './dialogs';

export async function shareSpot(w: Waypoint) {
  const include = await checklistDialog('Share this spot', shareChoices(w), { message: shareWarning(w), okText: 'Share' });
  if (!include) return;
  if (!include.length) return showAlert('Nothing to share', 'Check at least one item.');
  try {
    const text = shareText(w, include, settings.coordFormat);
    const photos = include.includes('photos') ? await sharePhotos(w, include.includes('name')) : [];
    const title = include.includes('name') && w.name.trim() ? w.name.trim() : 'Spot';
    if (!photos.length) {
      if ((await shareTextOut(text, title)) === 'copied') await toast('Copied (this device has no share sheet)');
      return;
    }
    const res = await shareImages(photos, { text, title });
    if (res === 'downloaded') await toast('Photos saved and text copied (this browser can’t share files)');
  } catch (e: any) {
    await showAlert('Share failed', String(e?.message ?? e));
  }
}
