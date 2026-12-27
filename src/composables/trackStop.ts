import { Capacitor } from '@capacitor/core';
import { formatDistance } from '../lib/geo';
import { setSettings, settings } from '../lib/settings';
import { tracking } from '../lib/tracking';
import { confirmDialog, confirmWithBox, presentToast } from './dialogs';

/** The note after Stop: what was saved, and where to find it. */
export function savedTrackText(t: { distance: number; empty?: boolean } | null, units: 'imperial' | 'metric'): string {
  if (t?.empty) return NOTHING_RECORDED;
  return t ? `Track saved · ${formatDistance(t.distance, units)}` : 'Track saved';
}
/** Stopped before the GPS logged a line (fewer than two points): nothing is kept (see tracking.stop). */
export const NOTHING_RECORDED = 'Nothing recorded — track not saved';

/**
 * Stop the recording, asked first (Stop sits on the toolbar between Spots and Measure: a mis-tap with gloves must not
 * end a long recording), then a short note says it was saved, with View to open Tracks. False when not stopped.
 */
export async function stopTrackAsked(openTracks?: () => void): Promise<boolean> {
  if (!(await confirmDialog('Stop recording?', 'The track so far is saved. Tap Record to start a new one.', 'Stop', true))) return false;
  const t = await tracking.stop();
  await presentToast({
    message: savedTrackText(t, settings.units),
    duration: 4000,
    // nothing kept: nothing to view
    buttons: openTracks && !t?.empty ? [{ text: 'View', handler: openTracks }] : undefined,
  });
  return true;
}

export const START_RECORDING_TITLE = 'Start recording your walk?';
export const START_RECORDING_TEXT = 'It keeps going with the screen off. Your saved tracks are under More → Tracks.';

/** In a browser the recording stops when the screen goes off, so the web app says that instead. */
export const START_RECORDING_WEB_TEXT = 'Keep the screen on and this page open: a browser stops recording when the screen goes off. Your saved tracks are under More → Tracks.';
export const startRecordingText = () => (Capacitor.isNativePlatform() ? START_RECORDING_TEXT : START_RECORDING_WEB_TEXT);

/**
 * Start recording from the map's Record button. The first time (until "Don't ask again" is checked) it asks
 * first, so a tap meant to open tracks doesn't start a surprise recording. False when not started.
 */
export async function startTrackAsked(): Promise<boolean> {
  if (settings.askBeforeRecording) {
    const answer = await confirmWithBox(START_RECORDING_TITLE, startRecordingText(), 'Start', "Don't ask again");
    if (!answer) return false;
    if (answer.checked) setSettings({ askBeforeRecording: false });
  }
  await tracking.start();
  return true;
}
