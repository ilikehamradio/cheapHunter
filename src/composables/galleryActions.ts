/** Save and Share as the Gallery's two screens ask for them: the words around lib/galleryOut.ts. */
import type { GalleryPhoto } from '../lib/gallery';
import { canShare, closeJob, job, photosWord, saveClean, savePhotos, sharePhotos, working } from '../lib/galleryOut';
import { onPhone } from '../lib/platform/photoOut';
import { confirmDialog, presentToast, toast } from './dialogs';

const busy = () => working() && (void toast('Still busy with the photos you picked before. Try again when that’s done.', 3500), true);

/** started: the page can stop selecting. */
export async function save(ps: GalleryPhoto[], started: () => void = () => {}) {
  if (busy()) return;
  started();
  await savePhotos(ps);
}

export async function share(ps: GalleryPhoto[], started: () => void = () => {}, single = false) {
  if (busy()) return;
  if (!canShare(ps.length)) {
    const one = ps.length === 1;
    if (!(await confirmDialog('No share sheet here', `This browser can’t hand ${one ? 'a photo' : `${photosWord(ps.length)}`} to other apps. Download ${one ? 'a copy' : 'copies'} instead, without hidden details, and attach ${one ? 'it' : 'them'} to a message.`, 'Download'))) return;
    started();
    await saveClean(ps, single);
  } else {
    started();
    await sharePhotos(ps, single);
  }
  if (single) await sayOne();
}

/** The open photo's Save. */
export async function saveOne(p: GalleryPhoto) {
  if (busy()) return;
  await savePhotos([p], true);
  await sayOne();
}

/** What happened to the open photo, in a few words, with Retry when it didn't work. */
async function sayOne() {
  if (job.state !== 'over') return;
  const { words, left, kind } = job;
  closeJob();
  if (!left.length) {
    const said = kind !== 'save' ? words : /already/.test(words) ? 'It’s already in your phone’s photos.' : onPhone() ? 'Saved to your phone’s photos, in the album Cheap Hunter.' : 'Sent to your downloads.';
    return void toast(said, 3000);
  }
  const t = await presentToast({ message: words, duration: 8000, buttons: [{ text: 'Retry', role: 'retry' }] });
  if ((await t.onDidDismiss()).role !== 'retry') return;
  if (kind === 'share') await share(left, undefined, true);
  else await saveOne(left[0]);
}
