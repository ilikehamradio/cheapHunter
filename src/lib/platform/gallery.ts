/**
 * Photos through @capacitor/camera: the gallery and the camera. Every one in the app goes through here.
 *
 * On Android, the camera plugin's library sometimes leaves its "processing" spinner up after the photo is picked
 * (a race in io.ionic.libs:ioncamera-android: its "done" broadcast can come before the spinner listens for it),
 * covering the app until Back is pressed. Once chooseFromGallery has answered, with photos, a cancel or an error,
 * the library is done, so any spinner still up is closed (native GalleryLoadingPlugin).
 *
 * Both are slow system screens: they show at once that they were asked for and take no second tap meanwhile
 * (lib/platform/systemScreen.ts).
 */
import { Camera, type ChooseFromGalleryOptions, type MediaResult, type MediaResults, type TakePhotoOptions } from '@capacitor/camera';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { openSystemScreen } from './systemScreen';

const GalleryLoading = registerPlugin<{ dismiss(): Promise<void> }>('GalleryLoading');

export function chooseFromGallery(opts: ChooseFromGalleryOptions, id = 'gallery'): Promise<MediaResults> {
  return openSystemScreen(
    id,
    async () => {
      try {
        return await Camera.chooseFromGallery(opts);
      } finally {
        if (Capacitor.getPlatform() === 'android') await GalleryLoading.dismiss().catch(() => {});
      }
    },
    { label: 'Opening your photos…' },
  );
}

export function openCamera(opts: TakePhotoOptions, id = 'camera'): Promise<MediaResult> {
  return openSystemScreen(id, () => Camera.takePhoto(opts), { label: 'Opening the camera…' });
}
