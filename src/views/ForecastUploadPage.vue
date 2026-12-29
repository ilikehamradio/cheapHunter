<script setup lang="ts">
// Upload photos to the paired forecast server (admin access key only): pick photos on the phone, pick the camera, and the
// server saves them with the other photos and checks them for animals. Before the first upload to a storage the
// server's own write warning is shown word for word and must be checked. A share key sees a note and nothing is
// asked of the server. Nothing is kept on the phone but a note of the run in progress, so a run cut off by the app
// closing is told about next time (and its batch on the server closed). The upload itself runs outside this screen
// (lib/uploadRun.ts): left with Back and opened again, the screen shows the same one, still going. Photos are picked with Android's Files picker (their own names,
// any folder or SD card) or shared from another app (Android's share sheet, lib/sharedPhotos.ts: they're added to what's
// picked, and wait while the server isn't ready or an upload runs), the screen stays on while they upload, and with several storages, Save to picks one.
import { onIonViewDidEnter, onIonViewWillLeave } from '@ionic/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiCols from '../components/ui/UiCols.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { explainError, forecastServer, isHosted, loadPairing, openServerSettings, usesHttp } from '../lib/forecastServer';
import { HttpError } from '../lib/platform/http';
import { keepScreenOn } from '../lib/platform/keepAwake';
import { pickPhotos, type PickProgress } from '../lib/platform/pickers';
import { opening, reading, waiting } from '../lib/platform/systemScreen';
import {
  beginUpload, cameraLabels, cameraProblem, cancelUpload, existingCamera, firstCamera, getUploadInfo, keepUploadsHere, makeDefaultCamera, PICK_TYPES, retryList, showSaveTo,
  sortPicked, storageFor, storageLabels, summaryText, takeCutOffRun, type PickedPhoto, type RunMark, type UploadInfo,
} from '../lib/serverUpload';
import { fmtBytes } from '../lib/serverStorage';
import { abortUpload, claimUpload, runClaimed, uploading, uploadRefused } from '../lib/uploadRun';
import { addPhotos, lacksDate, sharedCount, sharedPhotos, takeShared, type SharedPhoto } from '../lib/sharedPhotos';

const { push } = useNav();

const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');

const info = ref<UploadInfo | null>(null);
const loadError = ref<string | null>(null);
const camera = ref('');
const newName = ref('');
const picked = ref<SharedPhoto[]>([]);
const leftOut = ref({ notPhoto: 0, tooBig: 0 });
const ticked = ref(false);
const askWarning = ref(false);
const run = toRef(uploading, 'run');
const last = toRef(uploading, 'last');
const busy = toRef(uploading, 'busy');
const message = ref<string | null>(null);
/** Upload was tapped with no camera picked: said under the picker until one is. */
const needCamera = ref(false);
const cameraEl = ref<HTMLSelectElement | null>(null);
/** The last run, cut off by the app closing (see markRun): told once, until dismissed or the next upload. */
const cutOff = ref<RunMark | null>(null);
/** Save to: the storage picked (null: the default storage), and whether the user picked it rather than the camera. */
const store = ref<number | null>(null);
const storePicked = ref(false);

const NEW = '__new__';
const camName = computed(() => (camera.value === NEW || !camera.value ? newName.value : camera.value).replace(/\s+/g, ' ').trim());
/** Each camera's name in the picker; two with the same name also show their folder. */
const labels = computed(() => cameraLabels(info.value?.cameras ?? []));
const saveTo = computed(() => (info.value ? showSaveTo(info.value) : false));
const storeNames = computed(() => storageLabels(info.value?.storages ?? []));
/** The storage to ask about and send to: none for the default one (as an older server expects). */
const storeArg = () => (store.value != null && store.value !== info.value?.defaultStorage ? store.value : null);
const pickedBytes = computed(() => picked.value.reduce((a, f) => a + f.size, 0));
const share = computed(() => {
  const r = run.value;
  if (!r || !r.total) return 0;
  return Math.min(1, (r.done + r.active.reduce((a, x) => a + x.share, 0)) / r.total);
});

// ---------- photos shared from another app ----------
/** What came in shares since the last upload: shown at the top of the screen (null: nothing did). */
const fromShare = ref<{ added: number; same: number; unreadable: number; tooMany: number; max: number; full: number } | null>(null);
/** Shared photos still on their way or waiting for this screen. */
const comingIn = computed(sharedCount);
const undated = computed(() => picked.value.filter(lacksDate).length);
const photosWord = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'photo' : 'photos'}`;

/** Put the waiting shared photos on the list, once the server can take photos and no upload is running. */
function takeIn() {
  const i = info.value;
  if (!i?.ok || busy.value) return;
  const b = takeShared();
  if (!b) return;
  const s = sortPicked(b.files, i.limits.maxFileBytes);
  const { list, same } = addPhotos(picked.value, s.send as SharedPhoto[]);
  const f = { ...(fromShare.value ?? { added: 0, same: 0, unreadable: 0 }), tooMany: 0, max: 0, full: 0 };
  message.value = null;
  if (list.length > i.limits.maxFiles) {
    fromShare.value = { ...f, full: list.length }; // none of them: the ones picked before stay as they were
    return;
  }
  fromShare.value = {
    added: f.added + list.length - picked.value.length,
    same: f.same + same,
    unreadable: f.unreadable + b.unreadable,
    tooMany: b.tooMany,
    max: b.max,
    full: 0,
  };
  picked.value = list;
  leftOut.value = { notPhoto: leftOut.value.notPhoto + s.notPhoto, tooBig: leftOut.value.tooBig + s.tooBig };
}
watch(() => {
  const w = sharedPhotos.waiting;
  return [info.value, busy.value, sharedPhotos.reading, w.files.length, w.unreadable, w.tooMany];
}, takeIn, { immediate: true });

function leaveOutUndated() {
  const n = undated.value;
  picked.value = picked.value.filter((f) => !lacksDate(f));
  if (fromShare.value) fromShare.value = { ...fromShare.value, added: Math.max(0, fromShare.value.added - n) };
}
function clearPicked() {
  picked.value = [];
  leftOut.value = { notPhoto: 0, tooBig: 0 };
  fromShare.value = null;
  message.value = null;
  askWarning.value = false;
}

/** quiet: a refresh after an upload; if it fails (the signal is still gone) the screen and its summary stay as they are. */
async function load(quiet = false, followed = 0) {
  if (!quiet) loadError.value = null;
  try {
    info.value = await getUploadInfo(storeArg());
    // the only camera, or the default; several and no default: none picked (the first in the list is a guess that sends
    // photos to the wrong camera). One picked already stays.
    if (!camera.value) camera.value = info.value.cameras.length ? firstCamera(info.value.cameras) : NEW;
    if (store.value === null) store.value = info.value.defaultStorage;
    if (followed < 2 && followCamera()) return load(quiet, followed + 1); // at most twice, whatever the server answers
  } catch (e) {
    if (quiet && info.value) return;
    loadError.value = e instanceof HttpError && e.status === 404 ? "Your server doesn't support uploads yet: update it." : explainError(e);
  }
}

/**
 * Until the user picks a storage, it follows the camera: the storage its photos are on already, else the
 * default one (like the server's web page). True when that changed it, and the screen needs asking again.
 */
function followCamera(): boolean {
  const i = info.value;
  // without Save to (one storage can take uploads) it still moves off a default that can't take any to the one that can
  if (!i || storePicked.value || !i.storages.some((x) => x.ok)) return false;
  const want = storageFor(i, camera.value === NEW ? '' : camera.value);
  if (want === store.value) return false;
  store.value = want;
  return true;
}

watch(camera, () => {
  needCamera.value = false;
  if (!busy.value && followCamera()) void load();
});

/** Another camera is picked and the server keeps a default: it can become that. */
const canDefault = computed(() => {
  const cams = info.value?.cameras ?? [];
  return cams.length > 1 && cams.some((c) => c.default !== undefined) && cams.some((c) => c.camera === camera.value && !c.default);
});
const defaultError = ref<string | null>(null);
watch(camera, () => (defaultError.value = null));
/** Shown at once; back as it was, saying why, when the server doesn't take it. */
async function makeDefault() {
  const i = info.value;
  const id = camera.value;
  if (!i || !canDefault.value) return;
  const before = i.cameras;
  defaultError.value = null;
  i.cameras = before.map((c) => ({ ...c, default: c.camera === id }));
  try {
    await makeDefaultCamera(id);
  } catch (e) {
    i.cameras = before;
    defaultError.value = `Not saved as the default. ${explainError(e)}`;
  }
}

// the photo folder can only be read: the way out is right here, not a place to go and find
const fixing = ref(false);
const fixError = ref<string | null>(null);
/** Uploads are kept on the server from now on: said once, above the camera and the photos. */
const fixed = ref(false);
async function keepHere() {
  if (fixing.value) return;
  fixing.value = true;
  fixError.value = null;
  try {
    await keepUploadsHere();
    store.value = null;
    storePicked.value = false;
    fixed.value = true;
    await load();
  } catch (e) {
    fixError.value =
      e instanceof HttpError && (e.status === 401 || e.status === 403)
        ? `This key can't change where photos are kept. Ask the server's owner: on the server's own page, they open Settings, then Photos, and tap "${info.value?.fix?.button ?? 'Keep uploads on this server'}".`
        : e instanceof HttpError && e.status === 404
          ? "Your server can't do this from here yet: update it, or use its Settings, under Photos."
          : `That didn't work, and nothing was changed. ${e instanceof HttpError && e.detail ? e.detail : explainError(e)}`;
  } finally {
    fixing.value = false;
  }
}
/** Settings, at Photos: this page's own on the server, Server settings in the app. */
const toSettings = ref(false);
async function photoSettings() {
  if (isHosted()) return void push('/settings/photos');
  if (toSettings.value) return;
  toSettings.value = true;
  try {
    await openServerSettings('photos');
    await load();
  } catch (e) {
    await showAlert("Couldn't open the server's settings", explainError(e));
  } finally {
    toSettings.value = false;
  }
}

async function pickStore(ev: Event) {
  const id = Number((ev.target as HTMLSelectElement).value);
  if (!Number.isInteger(id) || id === store.value) return;
  storePicked.value = true;
  store.value = id;
  askWarning.value = false; // each storage has its own warning: asked again for this one if needed
  ticked.value = false;
  await load();
}

/** The upload was started before this screen opened: said at the top, as its own section is further down. */
const before = ref(false);
/** An upload is running already (this screen was left and opened again): show it as it was started. */
function join() {
  const p = uploading.pick!;
  info.value = p.info;
  store.value = p.store;
  storePicked.value = p.storePicked;
  const known = p.info.cameras.some((c) => c.camera === p.camera);
  camera.value = known ? p.camera : NEW;
  if (!known) newName.value = p.camera;
  before.value = true;
}
/** It ended, whichever screen started it: a new camera is in the list now. */
watch(
  () => uploading.ended,
  async () => {
    const name = uploading.pick?.camera;
    if (!info.value || !admin.value) return;
    await load(true);
    if (!busy.value && info.value.cameras.some((c) => c.camera === name)) camera.value = name!;
  },
);

let gone = false;
onMounted(async () => {
  if (!forecastServer.loaded) await loadPairing();
  if (gone) return;
  if (busy.value) return join();
  if (uploading.server !== pairing.value?.url) last.value = null; // how an upload to another server ended
  before.value = last.value !== null;
  if (admin.value && pairing.value) cutOff.value = await takeCutOffRun(pairing.value.url);
  if (admin.value) await load();
});

// the app keeps this screen while another server or key is paired: start over with the new one (its storages,
// cameras and warning), rather than staying on "Asking your server…" or showing the old server's
watch(
  () => `${pairing.value?.url ?? ''} ${pairing.value?.role ?? ''}`,
  (now, before) => {
    if (now === before || busy.value) return;
    info.value = null;
    loadError.value = null;
    camera.value = '';
    store.value = null;
    storePicked.value = false;
    // photos picked for the old server aren't sent to another one by mistake; a share still waiting has no server yet
    picked.value = [];
    fromShare.value = null;
    leftOut.value = { notPhoto: 0, tooBig: 0 };
    askWarning.value = false;
    ticked.value = false;
    last.value = null;
    message.value = null;
    fixed.value = false;
    fixError.value = null;
    if (admin.value) void load();
  },
);

// the screen stays on only while photos upload, and only while this screen is showing
let showing = true;
onIonViewWillLeave(() => {
  showing = false;
  void keepScreenOn('upload', false);
});
onIonViewDidEnter(() => {
  showing = true;
  if (busy.value) void keepScreenOn('upload', true);
});
onBeforeUnmount(() => {
  gone = true;
  showing = false;
  void keepScreenOn('upload', false);
  if (!busy.value) last.value = null; // it has been seen
});

/** Which button shows the spinner while Android's picker comes up (lib/platform/systemScreen.ts). */
const CHOOSE = 'upload-choose';
/** While a large selection is read after the picker closes: how far (Android says; null until it does). */
const readProgress = ref<PickProgress | null>(null);

async function choose() {
  if (!info.value || waiting(CHOOSE)) return;
  message.value = null;
  readProgress.value = null;
  try {
    const all: PickedPhoto[] = await pickPhotos(CHOOSE, PICK_TYPES, (p) => (readProgress.value = p));
    if (!info.value) return; // the screen moved on while the picker was up
    const s = sortPicked(all, info.value.limits.maxFileBytes);
    // with shared photos on the list, these are added to them; otherwise they take the place of an earlier pick
    if (fromShare.value) s.send = addPhotos(picked.value, s.send as SharedPhoto[]).list;
    if (s.send.length > info.value.limits.maxFiles) {
      message.value = `That's ${s.send.length.toLocaleString()} photos: upload at most ${info.value.limits.maxFiles.toLocaleString()} at a time.`;
      return;
    }
    picked.value = s.send;
    leftOut.value = { notPhoto: s.notPhoto, tooBig: s.tooBig };
    last.value = null;
  } catch (e: any) {
    if (!/cancel/i.test(String(e?.message ?? e))) message.value = explainError(e);
  } finally {
    readProgress.value = null;
  }
}

async function upload() {
  const i = info.value;
  if (!i || !picked.value.length || busy.value) return;
  if (!camera.value) {
    // said at the picker itself, and the picker is brought back into view: on a short phone it has scrolled off
    // the top by the time Upload is tapped, and a message under the button would point at something out of sight
    message.value = null;
    needCamera.value = true;
    await nextTick();
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    cameraEl.value?.scrollIntoView?.({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    cameraEl.value?.focus?.({ preventScroll: true });
    return;
  }
  let name = camName.value;
  const typed = camera.value === NEW || !camera.value;
  // a typed name that is a camera already there: add to that camera rather than making a second one with its name
  const same = typed ? existingCamera(name, i.cameras) : null;
  // an existing camera is sent as the server listed it; only a new name is checked here
  const bad = typed && !same ? cameraProblem(name) : null;
  if (same) {
    const label = labels.value.get(same.camera) ?? same.name;
    if (!(await confirmDialog('That camera is already here', `You already have a camera called “${label}”. Add these photos to it?`, 'Add to it'))) return;
    camera.value = same.camera;
    name = same.camera;
  }
  if (bad) {
    message.value = bad;
    return;
  }
  if (!i.accepted && !askWarning.value) {
    askWarning.value = true;
    ticked.value = false;
    return;
  }
  if (!i.accepted && !ticked.value) return;
  message.value = null;
  const files = picked.value;
  before.value = false;
  claimUpload(pairing.value!.url, { camera: name, info: i, store: store.value, storePicked: storePicked.value });
  let id: string;
  try {
    id = await beginUpload(name, files, i.accepted ? undefined : i.warning?.version, storeArg());
  } catch (e) {
    uploadRefused(gone ? { files, why: e } : undefined);
    if (gone) return;
    if (e instanceof HttpError && e.body?.needs_ack) {
      await load(); // the warning changed: show the new one
      askWarning.value = true;
      ticked.value = false;
      return;
    }
    // an existing camera whose folder name the server won't take uploads for (it reads any folder name)
    message.value =
      (!typed || same) && e instanceof HttpError && e.status === 422 && cameraProblem(name)
        ? `Your server can't take uploads for “${labels.value.get(name) ?? name}” yet: its folder name has characters uploads don't allow. Pick another camera, or “New camera…”.`
        : explainError(e);
    return;
  }
  i.accepted = true;
  askWarning.value = false;
  cutOff.value = null;
  picked.value = [];
  fromShare.value = null;
  const skipped = { not_photo: leftOut.value.notPhoto, too_big: leftOut.value.tooBig };
  leftOut.value = { notPhoto: 0, tooBig: 0 };
  if (showing) void keepScreenOn('upload', true);
  await runClaimed(id, name, labels.value.get(name) ?? name, files, skipped, storeArg());
}

async function stop() {
  const r = run.value;
  if (!r) return;
  if (!(await confirmDialog('Stop uploading?', 'Photos already sent stay on the server. You can send the rest later.', 'Stop', true))) return;
  if (!abortUpload()) return; // it ended while the question was up
  try {
    await cancelUpload(run.value?.id ?? r.id);
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 409)) await showAlert("Couldn't stop it", explainError(e));
  }
}

function again() {
  if (!last.value) return;
  // photos shared meanwhile stay on the list
  picked.value = addPhotos(retryList(last.value), picked.value).list;
  if (!fromShare.value) leftOut.value = { notPhoto: 0, tooBig: 0 };
  last.value = null;
}
</script>

<template>
  <AppPage title="Upload photos">
    <!-- no server (after Disconnect, or an old link): say so with the way to connect, not a dead end (A11) -->
    <div v-if="comingIn && (!pairing || !admin || !info?.ok || busy)" class="banner note" role="status" data-test="shared-waiting">
      <span v-if="sharedPhotos.reading && !busy"><span class="spin" aria-hidden="true" /> Reading the photos you shared…</span>
      <span v-else-if="busy"><b>{{ photosWord(comingIn) }}</b> you just shared {{ comingIn === 1 ? 'is' : 'are' }} next: {{ comingIn === 1 ? 'it goes' : 'they go' }} on the list when this upload ends.</span>
      <span v-else-if="!pairing"><b>{{ photosWord(comingIn) }}</b> ready to upload. Photos go to your own forecast server, and this phone isn’t connected to one yet. Connect it, and {{ comingIn === 1 ? 'it’s' : 'they’re' }} here waiting (until you close the app).</span>
      <span v-else-if="!admin"><b>{{ photosWord(comingIn) }}</b> shared, but the key on this phone can’t upload.</span>
      <span v-else><b>{{ photosWord(comingIn) }}</b> you shared {{ comingIn === 1 ? 'is' : 'are' }} waiting for your server.</span>
    </div>
    <div v-if="!pairing" class="pad muted" data-test="not-paired">
      No forecast server paired.
      <UiButton title="Connect a server" icon="qrcode-scan" data-test="connect-server" style="margin-top: 12px" @click="push('/forecast/pair')" />
    </div>
    <div v-else-if="!admin" class="pad muted" data-test="not-admin">Only the server's owner can upload photos or change where they're kept: that takes the admin access key, and yours is a read-only one. Ask the server's owner.
      <UiButton title="Connect with the admin key" kind="secondary" icon="qrcode-scan" data-test="connect-admin" style="margin-top: 12px" @click="push('/forecast/pair')" />
    </div>
    <template v-else>
      <div v-if="loadError" class="banner bad" data-test="load-error">
        {{ loadError }}
        <UiButton title="Try again" kind="secondary" icon="refresh" @click="load()" />
      </div>
      <div v-else-if="!info" class="loading"><span class="spinner" /> Asking your server…</div>
      <!-- a folder the server can only read: the plain words and the button that sorts it out; else the reason and where to fix it -->
      <div v-else-if="!info.ok && info.fix" class="pad col" data-test="read-only">
        <p>{{ info.fix.message }}</p>
        <p class="muted small">The photos you have stay where they are, and the server still reads them.</p>
        <p v-if="fixError" class="err" role="alert" data-test="fix-error">{{ fixError }}</p>
        <UiButton :title="fixError ? 'Try again' : info.fix.button" icon="harddisk" :loading="fixing" data-test="keep-here" @click="keepHere" />
        <UiButton :title="isHosted() ? 'Open Settings › Photos & storage' : 'Open Server settings'" kind="ghost" icon="cog-outline" :loading="toSettings" data-test="photo-settings" @click="photoSettings" />
      </div>
      <div v-else-if="!info.ok" class="banner bad" data-test="problem">
        {{ info.problem }}
        <UiButton :title="isHosted() ? 'Open Settings › Photos & storage' : 'Open Server settings'" kind="secondary" icon="cog-outline" :loading="toSettings" data-test="photo-settings" @click="photoSettings" />
      </div>
      <template v-else>
        <div v-if="cutOff" class="banner warn" role="status" data-test="cut-off">
          <span>
            Your last upload was cut off when the app closed: {{ cutOff.done.toLocaleString() }} of {{ cutOff.total.toLocaleString() }}
            {{ cutOff.total === 1 ? 'photo' : 'photos' }} to “{{ cutOff.camera }}” were done. Choose the same photos again and upload them: the ones
            already on your server are skipped, so nothing is saved twice.
          </span>
          <UiButton title="OK" kind="secondary" data-test="cut-off-ok" @click="cutOff = null" />
        </div>
        <!-- opened again during an upload, or after it ended: how it goes, where it's seen first -->
        <div v-if="before && (busy || last)" class="banner note" role="status" data-test="still">
          <template v-if="busy">
            <span v-if="run"><b>Still uploading:</b> {{ run.done.toLocaleString() }} of {{ run.total.toLocaleString() }}<template v-if="run.done"> · {{ summaryText(run.counts) }}</template></span>
            <span v-else>Starting the upload…</span>
            <div v-if="run" class="bar" role="progressbar" aria-label="Upload" :aria-valuenow="Math.round(share * 100)" aria-valuemin="0" aria-valuemax="100">
              <div class="fill" :style="{ width: `${share * 100}%` }" />
            </div>
          </template>
          <span v-else-if="last"><b>Your last upload ended:</b> {{ summaryText(last.counts) }}. More under Done.</span>
        </div>
        <!-- shared from another app: what came, and what to do next, before anything else on the screen -->
        <div v-if="fromShare || (sharedPhotos.reading && !busy)" class="banner note" role="status" data-test="shared-in">
          <span v-if="sharedPhotos.reading">
            <span class="spin" aria-hidden="true" /> Reading the photos you shared<template v-if="sharedPhotos.progress">: {{ sharedPhotos.progress.done.toLocaleString() }} of {{ sharedPhotos.progress.total.toLocaleString() }}</template>…
          </span>
          <template v-else-if="fromShare">
            <span v-if="fromShare.full" data-test="shared-full">That would make {{ photosWord(fromShare.full) }}, and {{ info.limits.maxFiles.toLocaleString() }} is the most in one upload. The ones you just shared weren’t added: upload these first, then share them again.</span>
            <template v-else-if="undated && undated === picked.length" />
            <span v-else-if="fromShare.added" data-test="shared-added"><b>{{ photosWord(fromShare.added) }}</b> added. Check the camera, then tap Upload. Nothing is sent before that.</span>
            <span v-else-if="fromShare.same">Already on the list: nothing was added twice.</span>
            <span v-else-if="picked.length">Nothing was added to your list.</span>
            <span v-else>No photos to upload in what you shared{{ leftOut.notPhoto ? ': only JPEG photos (.JPG) are sent' : '' }}.</span>
            <span v-if="fromShare.tooMany" data-test="shared-too-many">That was {{ photosWord(fromShare.tooMany) }} in one share, and {{ fromShare.max.toLocaleString() }} is the most. Share fewer at a time, or tap Choose photos.</span>
            <span v-if="fromShare.unreadable" data-test="shared-unreadable">
              {{ photosWord(fromShare.unreadable) }} couldn’t be read. Share {{ fromShare.unreadable === 1 ? 'it' : 'them' }} again, or save {{ fromShare.unreadable === 1 ? 'it' : 'them' }} to your phone in the other app and tap Choose photos.
            </span>
            <template v-if="undated">
              <span data-test="shared-undated">
                <b>{{ photosWord(undated) }} {{ undated === 1 ? 'has' : 'have' }} no date inside,</b> so your server won’t save {{ undated === 1 ? 'it' : 'them' }}.
                Some apps take the date out when they share: in that app, save the original {{ undated === 1 ? 'photo' : 'photos' }} to your phone, then tap Choose photos.
              </span>
              <UiButton :title="undated === 1 ? 'Leave that one out' : `Leave those ${undated.toLocaleString()} out`" kind="secondary" icon="image-off-outline" data-test="leave-undated" @click="leaveOutUndated" />
            </template>
            <UiButton v-if="!picked.length || undated || fromShare.unreadable || fromShare.tooMany" title="Choose photos" kind="secondary" icon="image-multiple-outline" :disabled="waiting(CHOOSE)" data-test="shared-choose" @click="choose" />
          </template>
        </div>
        <p v-if="fixed" class="pad" role="status" data-test="fixed">Uploads are kept on this server now. Pick the camera and choose your photos.</p>
        <UiCols>
          <UiSection title="Where they go">
            <div class="pad col">
              <template v-if="saveTo">
                <label class="label" for="savestore">Save to</label>
                <select id="savestore" class="field" :value="store ?? undefined" data-test="save-to" :disabled="busy" @change="pickStore">
                  <option v-for="x in info.storages" :key="x.id" :value="x.id" :disabled="!x.ok">{{ storeNames.get(x.id) }}</option>
                </select>
                <p class="muted small">Each camera's photos go to the storage that already has them, unless you pick another here.</p>
              </template>
              <p class="where" data-test="where">Saved to <b>{{ info.where }}</b>, in a folder for each camera. Nothing there is ever overwritten or deleted.</p>
              <p v-if="info.becomesSource" class="muted small">Nothing is set up to hold photos yet, so they're kept on the server, and it reads photos from there from now on.</p>
              <p class="muted small" data-test="reminder">
                {{ info.accepted ? 'You accepted the warning about the server writing here. Keep your own backup.' : info.reminder }}
              </p>
            </div>
          </UiSection>

          <UiSection title="Which camera are they from?">
            <div class="pad col">
              <select ref="cameraEl" v-model="camera" class="field" :class="{ needed: needCamera }" aria-label="Camera" data-test="camera" :disabled="busy" :aria-invalid="needCamera || undefined">
                <option v-if="!camera" value="" disabled>Pick a camera…</option>
                <option v-for="c in info.cameras" :key="c.camera" :value="c.camera">{{ labels.get(c.camera) ?? c.name }}{{ c.default ? ' · Default' : '' }}</option>
                <option :value="NEW">New camera…</option>
              </select>
              <button v-if="canDefault" type="button" class="mkdefault" data-test="make-default" @click="makeDefault">Make this the default</button>
              <p v-if="defaultError" class="err small" role="alert" data-test="default-error">{{ defaultError }}</p>
              <p v-if="needCamera" class="err small" role="alert" data-test="camera-needed">Pick the camera these photos are from.</p>
              <input
                v-if="camera === NEW"
                v-model="newName"
                class="field"
                type="text"
                maxlength="64"
                placeholder="New camera's name, e.g. North feeder"
                aria-label="New camera's name"
                data-test="new-camera"
                :disabled="busy"
              />
            </div>
          </UiSection>
          <template #more>
            <UiSection title="Photos">
              <div class="pad col">
                <!-- the spinner is on at once and stays until Android's picker is up; no second tap meanwhile -->
                <UiButton
                  title="Choose photos (one or many)"
                  icon="image-multiple-outline"
                  kind="secondary"
                  :disabled="busy || (waiting(CHOOSE) && !opening(CHOOSE))"
                  :loading="opening(CHOOSE)"
                  data-test="choose"
                  @click="choose"
                />
                <!-- back from the picker with a large selection: its names and sizes are still being read -->
                <div v-if="reading(CHOOSE)" class="reading" role="status" data-test="reading">
                  <span class="spin" aria-hidden="true" />
                  <span v-if="readProgress">Reading your selection: {{ readProgress.done.toLocaleString() }} of {{ readProgress.total.toLocaleString() }} photos…</span>
                  <span v-else>Reading your selection…</span>
                  <div
                    v-if="readProgress"
                    class="bar thin"
                    role="progressbar"
                    aria-label="Photos read"
                    :aria-valuenow="Math.round((readProgress.done / readProgress.total) * 100)"
                    aria-valuemin="0"
                    aria-valuemax="100"
                  >
                    <div class="fill" :style="{ width: `${(readProgress.done / readProgress.total) * 100}%` }" />
                  </div>
                </div>
                <p class="muted small" data-test="pick-hint">
                  Pick as many photos as you like, or a whole camera folder: open the folder (often called DCIM), then tap ⋮ and Select all.
                  Camera photos (.JPG files), up to {{ fmtBytes(info.limits.maxFileBytes) }} each.
                </p>
                <p v-if="picked.length || leftOut.notPhoto || leftOut.tooBig" data-test="picked">
                  <template v-if="picked.length"><b>{{ picked.length.toLocaleString() }} {{ picked.length === 1 ? 'photo' : 'photos' }}</b> picked ({{ fmtBytes(pickedBytes) }}).</template>
                  <template v-else>No JPEG photos in what you {{ fromShare ? 'shared' : 'picked' }}.</template>
                  <template v-if="leftOut.notPhoto">{{ ' ' }}{{ leftOut.notPhoto }} {{ leftOut.notPhoto === 1 ? "file isn't a JPEG photo" : "files aren't JPEG photos" }} (left out: only JPEG photos are sent).</template>
                  <template v-if="leftOut.tooBig"> {{ leftOut.tooBig }} too big (left out).</template>
                </p>

                <div v-if="askWarning && info.warning" class="warning" role="group" aria-labelledby="wtitle" data-test="warning">
                  <h3 id="wtitle">{{ info.warning.title }}</h3>
                  <ul>
                    <li v-for="(p, n) in info.warning.points" :key="n">{{ p }}</li>
                  </ul>
                  <label class="accept"><input v-model="ticked" type="checkbox" data-test="accept" /> {{ info.warning.accept }}</label>
                </div>

                <UiButton
                  v-if="picked.length && !run"
                  :title="`Upload ${picked.length.toLocaleString()} ${picked.length === 1 ? 'photo' : 'photos'}`"
                  icon="upload"
                  :disabled="busy || (askWarning && !ticked)"
                  :loading="busy && !run"
                  data-test="upload"
                  @click="upload"
                />
                <UiButton v-if="fromShare && picked.length && !run && !busy && !askWarning" title="Clear the list" kind="ghost" icon="close" data-test="clear-picked" @click="clearPicked" />
                <UiButton v-if="askWarning" title="Cancel" kind="ghost" data-test="cancel-warning" @click="askWarning = false" />
                <p v-if="message" class="err small" data-test="message">{{ message }}</p>
              </div>
            </UiSection>

            <UiSection v-if="run" title="Uploading">
              <div class="pad col" data-test="running">
                <div>{{ run.done.toLocaleString() }} of {{ run.total.toLocaleString() }} · {{ summaryText(run.counts) }}</div>
                <div class="bar" role="progressbar" aria-label="All photos" :aria-valuenow="Math.round(share * 100)" aria-valuemin="0" aria-valuemax="100">
                  <div class="fill" :style="{ width: `${share * 100}%` }" />
                </div>
                <div v-for="a in run.active" :key="a.name" class="file">
                  <div class="small name">{{ a.name }}</div>
                  <div class="bar thin" role="progressbar" :aria-label="a.name" :aria-valuenow="Math.round(a.share * 100)" aria-valuemin="0" aria-valuemax="100">
                    <div class="fill" :style="{ width: `${a.share * 100}%` }" />
                  </div>
                </div>
                <p class="muted small">Keep this screen open: it stays on until the upload ends. If the signal drops, each photo is tried again.</p>
                <UiButton title="Stop" kind="secondary" icon="cancel" data-test="stop" @click="stop" />
              </div>
            </UiSection>

            <UiSection v-if="last" title="Done">
              <div class="pad col" data-test="summary">
                <b>{{ summaryText(last.counts) }}.</b>
                <span v-if="last.left.length" class="small">{{ last.left.length.toLocaleString() }} {{ last.left.length === 1 ? "photo wasn't" : "photos weren't" }} sent.</span>
                <span v-if="last.fatal" class="err small" data-test="fatal">{{ last.fatal }}</span>
                <span v-if="last.counts.added && !last.fatal" class="muted small" data-test="next">{{
                  info.waitsForModels
                    ? 'The new photos are saved. They wait in line until the animal models are downloaded on the server (Settings › Advanced › Detection models).'
                    : 'The new photos are being checked for animals now.'
                }}</span>
                <!-- photos without a date: not saved, by name. Sending them again won't help, so they aren't in Try again -->
                <div v-if="last.undated.length" class="undated small" data-test="undated">
                  <b>{{ last.undated.length === 1 ? 'This photo has no date in it, so it wasn’t saved:' : 'These photos have no date in them, so they weren’t saved:' }}</b>
                  <ul>
                    <li v-for="(name, n) in last.undated.slice(0, 20)" :key="n" data-test="undated-name">{{ name }}</li>
                  </ul>
                  <details v-if="last.undated.length > 20">
                    <summary>{{ (last.undated.length - 20).toLocaleString() }} more</summary>
                    <ul>
                      <li v-for="(name, n) in last.undated.slice(20)" :key="n" data-test="undated-name">{{ name }}</li>
                    </ul>
                  </details>
                  <span class="muted">The server needs to know when a photo was taken. Edited photos, and ones sent in a message, often lose their date: pick the {{ last.undated.length === 1 ? 'one' : 'ones' }} from the camera’s card.</span>
                </div>
                <!-- which ones, and why: one bad photo among hundreds can't be found otherwise -->
                <span v-for="(x, n) in last.failed.slice(0, 20)" :key="n" class="small why" data-test="why">{{ x.file.name }}{{ x.why ? `: ${x.why}` : '' }}</span>
                <UiButton
                  v-if="retryList(last).length"
                  :title="retryList(last).length === 1 ? 'Try it again' : `Try those ${retryList(last).length.toLocaleString()} again`"
                  icon="refresh"
                  kind="secondary"
                  data-test="again"
                  @click="again"
                />
              </div>
            </UiSection>
          </template>
        </UiCols>
      </template>

      <p class="muted foot" data-test="foot">
        Photos go only to your own CheapHunter Forecast server ({{ pairing.url }}),
        <template v-if="usesHttp(pairing)">over plain http, which isn't encrypted (you agreed to it).</template>
        <template v-else>over its encrypted connection (https).</template> Photos already there are skipped, so sending the same photos again is safe. Some states restrict trail cameras or using their photos for hunting:
        check your state's regulations.
      </p>
    </template>
  </AppPage>
</template>

<style scoped>
.banner {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.warn {
  border-left: 4px solid #e2a100;
  background: rgba(226, 161, 0, 0.14);
  color: var(--ch-ink);
}
.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
}
.note {
  border: 1px solid var(--ch-line);
  border-left: 4px solid var(--ch-brand);
  background: var(--ch-card);
  color: var(--ch-ink);
}
.note .spin {
  display: inline-block;
  vertical-align: -3px;
  margin-right: 6px;
}
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px;
  color: var(--ch-sub);
}
.spinner {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.label {
  font-size: 13px;
  font-weight: 600;
}
.where {
  margin: 0;
  overflow-wrap: anywhere;
}
.small {
  font-size: 13px;
  margin: 0;
}
.err {
  color: var(--ch-danger);
}
.why {
  overflow-wrap: anywhere;
}
.undated ul {
  margin: 4px 0;
  padding-left: 20px;
  overflow-wrap: anywhere;
}
.undated summary {
  padding: 13px 0;
  cursor: pointer;
}
.mkdefault {
  align-self: flex-start;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 14px;
}
.field.needed {
  border-color: var(--ch-danger);
}
.field {
  font: inherit;
  font-size: 16px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-bg, transparent);
  color: inherit;
  width: 100%;
  box-sizing: border-box;
}
.warning {
  border-left: 4px solid var(--ch-danger);
  background: var(--ch-danger-soft);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 14px;
}
.warning h3 {
  margin: 0 0 6px;
  font-size: 15px;
}
.warning ul {
  margin: 0 0 8px;
  padding-left: 18px;
}
.warning li {
  margin: 4px 0;
}
.accept {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-weight: 600;
}
.bar {
  height: 10px;
  border-radius: 5px;
  background: var(--ch-line);
  overflow: hidden;
}
.bar.thin {
  height: 6px;
}
/* a large selection being read: a small spinner and how far, in the photos card (nothing covers the page) */
.reading {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 8px 10px;
  align-items: center;
  font-size: 14px;
}
.reading .bar {
  grid-column: 1 / -1;
}
.spin {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--ch-brand-ink, currentColor);
  border-right-color: transparent;
  animation: reading-spin 0.8s linear infinite;
}
@keyframes reading-spin {
  to {
    transform: rotate(360deg);
  }
}
.fill {
  height: 100%;
  background: var(--ch-brand);
  border-radius: 5px;
  transition: width 0.3s ease;
}
.name {
  overflow-wrap: anywhere;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
