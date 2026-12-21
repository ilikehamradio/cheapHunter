/**
 * Pick photos from the gallery through @capacitor/camera. Every gallery pick in the app goes through here.
 *
 * On Android, the camera plugin's library sometimes leaves its "processing" spinner up after the photo is picked
 * (a race in io.ionic.libs:ioncamera-android: its "done" broadcast can come before the spinner listens for it),
 * covering the app until Back is pressed. Once chooseFromGallery has answered, with photos, a cancel or an error,
 * the library is done, so any spinner still up is closed (native GalleryLoadingPlugin).
 */
import { Camera, type ChooseFromGalleryOptions, type MediaResults } from '@capacitor/camera';
import { Capacitor, registerPlugin } from '@capacitor/core';

const GalleryLoading = registerPlugin<{ dismiss(): Promise<void> }>('GalleryLoading');

export async function chooseFromGallery(opts: ChooseFromGalleryOptions): Promise<MediaResults> {
  try {
    return await Camera.chooseFromGallery(opts);
  } finally {
    if (Capacitor.getPlatform() === 'android') await GalleryLoading.dismiss().catch(() => {});
  }
}
