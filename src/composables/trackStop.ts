import { toastController } from '@ionic/vue';
import { formatDistance } from '../lib/geo';
import { settings } from '../lib/settings';
import { tracking } from '../lib/tracking';
import { confirmDialog } from './dialogs';

/** The note after Stop: what was saved, and where to find it. */
export function savedTrackText(t: { distance: number } | null, units: 'imperial' | 'metric'): string {
  return t ? `Track saved · ${formatDistance(t.distance, units)}` : 'Track saved';
}

/**
 * Stop the recording, asked first (Stop sits on the toolbar between Spots and Measure: a mis-tap with gloves must not
 * end a long recording), then a short note says it was saved, with View to open Tracks. False when not stopped.
 */
export async function stopTrackAsked(openTracks?: () => void): Promise<boolean> {
  if (!(await confirmDialog('Stop recording?', 'The track so far is saved. Tap Track again to start a new one.', 'Stop', true))) return false;
  const t = await tracking.stop();
  const note = await toastController.create({
    message: savedTrackText(t, settings.units),
    duration: 4000,
    position: 'bottom',
    buttons: openTracks ? [{ text: 'View', handler: openTracks }] : undefined,
  });
  await note.present();
  return true;
}
