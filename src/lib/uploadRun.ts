/**
 * The upload that's running, kept outside the Upload photos screen: the screen can be left with Back and opened again
 * (by hand, or by a share from another app) and it shows the same upload, still going. In memory only, so it ends with
 * the app; markRun (serverUpload.ts) is what tells about one the app's closing cut off.
 */
import { reactive } from 'vue';
import { explainError } from './forecastServer';
import { keepScreenOn } from './platform/keepAwake';
import { markRun, runUpload, type Counts, type PickedPhoto, type RunState, type UploadInfo } from './serverUpload';

/** What was picked for the upload, so a screen opened during it shows the same. `store`: Save to's choice. */
export type UploadPick = { camera: string; info: UploadInfo; store: number | null; storePicked: boolean };

const idle = () => ({
  /** From the tap on Upload (the server is asked first) until it's over. */
  busy: false,
  run: null as RunState | null,
  /** How the last one ended, until it has been seen. */
  last: null as RunState | null,
  pick: null as UploadPick | null,
  /** The server they went to. */
  server: '',
  /** Counts the uploads that ended. */
  ended: 0,
});
export const uploading = reactive(idle());
let ctrl: AbortController | null = null;

/** Upload was tapped: nothing else starts, and no note of a run is taken for a cut-off one, until it's over. */
export function claimUpload(server: string, pick: UploadPick) {
  Object.assign(uploading, { busy: true, run: null, server, pick });
}

/** The server didn't start it. With no screen left to say why, it's kept for when one opens, with the photos to try again. */
export function uploadRefused(tell?: { files: PickedPhoto[]; why: unknown }) {
  if (tell) {
    uploading.last = {
      id: '', total: tell.files.length, done: 0, counts: { added: 0, already: 0, not_photo: 0, too_big: 0, failed: 0 },
      active: [], failed: [], undated: [], left: tell.files, fatal: explainError(tell.why), stopped: false,
    };
    uploading.ended++;
  }
  uploading.busy = false;
}

/** Send the photos of a batch the server started. Resolves when it's over; `uploading.last` says how it went. */
export async function runClaimed(id: string, name: string, label: string, files: PickedPhoto[], skipped: Partial<Counts>, storage: number | null) {
  const mine = (ctrl = new AbortController());
  const current = () => ctrl === mine;
  uploading.last = null; // the summary of the upload before this one
  // a note of the run while it lasts (updated as photos finish), so a run cut off by the app closing is told about
  const mark = { server: uploading.server, id, camera: label, total: files.length, done: 0, started: Date.now() };
  await markRun(mark);
  const onChange = (s: RunState) => {
    if (!current()) return;
    uploading.run = s;
    if (s.done !== mark.done || s.id !== mark.id) void markRun(Object.assign(mark, { done: s.done, id: s.id }));
  };
  let end: RunState | null = null;
  try {
    end = await runUpload(id, name, files, { skipped, signal: mine.signal, storage, onChange });
  } finally {
    // done, failed or stopped: the screen may sleep again, and the run is over (nothing to tell next time)
    if (current()) {
      await markRun(null);
      void keepScreenOn('upload', false);
      ctrl = null;
      Object.assign(uploading, { busy: false, run: null, last: end, ended: uploading.ended + 1 });
    }
  }
}

/** Stop after the photos being sent. False: it was over already. */
export function abortUpload(): boolean {
  ctrl?.abort();
  return ctrl !== null;
}

/** Tests only: what the app's closing does. */
export function resetUploadRunForTests() {
  ctrl = null;
  Object.assign(uploading, idle());
}
