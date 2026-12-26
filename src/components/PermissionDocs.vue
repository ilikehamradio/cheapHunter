<script setup lang="ts">
import { Capacitor } from '@capacitor/core';
import { Camera, MediaTypeSelection, type MediaResult } from '@capacitor/camera';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { ref, watch } from 'vue';
import { presentToast, showAlert } from '../composables/dialogs';
import { addPermissionDoc, deletePermissionDoc, listPermissionDocs, sharePermissionDoc, shortDate, type PermissionDoc } from '../lib/markups';
import { displayUrl } from '../lib/platform/files';
import { chooseFromGallery } from '../lib/platform/gallery';
import MdiIcon from './ui/MdiIcon.vue';
import UiButton from './ui/UiButton.vue';

/**
 * Written-permission attachments for a parcel: photo of a signed slip, a screenshot
 * of an email/text, or a PDF. Stored in app storage, so they're available offline.
 */
const props = defineProps<{ featureKey: string }>();
const emit = defineEmits<{ change: [] }>();
const docs = ref<PermissionDoc[]>([]);
const urls = ref<Record<string, string>>({});
const viewing = ref<PermissionDoc | null>(null);
const busy = ref(false);
const isPdf = (d: PermissionDoc) => d.mime === 'application/pdf';
/** " from 11/14/2026", or nothing when the saved date isn't one (never "Invalid Date"). */
const fromDate = (d: PermissionDoc) => (shortDate(d.created) ? ` from ${shortDate(d.created)}` : '');

/** Deleted, but still undoable for a few seconds: hidden from the list, the file kept until the Undo toast goes. */
const pending = new Set<string>();
async function load() {
  docs.value = (await listPermissionDocs(props.featureKey)).filter((d) => !pending.has(d.id));
  for (const d of docs.value) if (!isPdf(d) && !urls.value[d.id]) urls.value[d.id] = await displayUrl(d.uri, d.mime);
}
watch(() => props.featureKey, load, { immediate: true });

type Item = { blob?: Blob; path?: string; mime?: string | null; name?: string | null };
async function attach(items: Item[]) {
  if (!items.length) return;
  busy.value = true;
  try {
    for (const it of items) await addPermissionDoc(props.featureKey, it);
    await load();
    emit('change');
  } catch (e: any) {
    await showAlert('Could not attach', e?.message ?? String(e));
  } finally {
    busy.value = false;
  }
}

/** Camera/gallery results come back as a local URL the WebView can read. */
async function fromMedia(r: MediaResult): Promise<Item> {
  const blob = await (await fetch(r.webPath ?? r.uri!)).blob();
  return { blob, mime: blob.type || 'image/jpeg' };
}
const canceled = (e: any) => /cancel/i.test(String(e?.message ?? e));

async function takePhoto() {
  try {
    const r = await Camera.takePhoto({ quality: 85, correctOrientation: true });
    await attach([await fromMedia(r)]);
  } catch (e: any) {
    if (!canceled(e)) await showAlert('Camera', `Couldn't take a photo: ${e?.message ?? e}.${Capacitor.getPlatform() === 'android' ? ' Allow camera access in Android Settings → Apps → Cheap Hunter.' : ''}`);
  }
}
async function pickImages() {
  try {
    const { results } = await chooseFromGallery({ mediaType: MediaTypeSelection.Photo, allowMultipleSelection: true, limit: 10, quality: 90 });
    await attach(await Promise.all(results.map(fromMedia)));
  } catch (e: any) {
    if (!canceled(e)) await showAlert('Photos', `Couldn't open your photos: ${e?.message ?? e}`);
  }
}
async function pickPdf() {
  try {
    const { files } = await FilePicker.pickFiles({ types: ['application/pdf'], limit: 1 });
    await attach(files.map((f) => ({ path: f.path, blob: f.blob, mime: 'application/pdf', name: f.name })));
  } catch (e: any) {
    if (!canceled(e)) await showAlert('Could not open file', e?.message ?? String(e));
  }
}

/** Visible Delete (each slip's trash button, or the viewer's): gone at once, with Undo for a few seconds (no confirm). */
async function remove(d: PermissionDoc) {
  viewing.value = null;
  pending.add(d.id);
  docs.value = docs.value.filter((x) => x.id !== d.id);
  const t = await presentToast({ message: 'Permission slip deleted', duration: 6000, buttons: [{ text: 'Undo', role: 'undo' }] });
  const { role } = await t.onDidDismiss();
  pending.delete(d.id);
  if (role !== 'undo') await deletePermissionDoc(d);
  await load();
  emit('change');
}

function open(d: PermissionDoc) {
  if (isPdf(d)) void sharePermissionDoc(d);
  else viewing.value = d;
}
</script>

<template>
  <div class="wrap">
    <div class="label">Written permission</div>
    <div v-if="docs.length" class="grid">
      <div v-for="d in docs" :key="d.id" class="slot">
        <button
          class="tile"
          :aria-label="isPdf(d) ? `PDF ${d.name ?? ''}` : `Permission photo${fromDate(d)}`"
          @click="open(d)"
        >
          <div v-if="isPdf(d)" class="pdf">
            <MdiIcon name="file-pdf-box" :size="34" color="#c62828" />
            <span class="pdf-name">{{ d.name ?? 'PDF' }}</span>
          </div>
          <img v-else class="thumb" :src="urls[d.id]" alt="" />
          <span class="date">{{ shortDate(d.created) }}</span>
        </button>
        <button
          class="tile-del"
          :aria-label="`Delete this ${isPdf(d) ? 'PDF' : 'photo'}${fromDate(d)}`"
          :data-test="`slip-delete-${d.id}`"
          @click="remove(d)"
        >
          <MdiIcon name="trash-can-outline" :size="20" color="#fff" />
        </button>
      </div>
    </div>
    <p v-else class="muted" style="margin: 0">
      Keep proof with you: photograph a signed permission slip, or attach a screenshot of the email or text. Saved on this phone, works offline.
    </p>
    <div class="buttons">
      <UiButton title="Camera" kind="secondary" icon="camera-outline" :loading="busy" @click="takePhoto" />
      <UiButton title="Photos" kind="secondary" icon="image-multiple-outline" :disabled="busy" @click="pickImages" />
      <UiButton title="PDF" kind="secondary" icon="file-pdf-box" :disabled="busy" @click="pickPdf" />
    </div>
    <div v-if="docs.length" class="muted" style="font-size: 12px">Tap a slip to see it full size.</div>

    <Teleport to="body">
      <div v-if="viewing" class="viewer">
        <div class="viewer-bar">
          <button aria-label="Close" @click="viewing = null"><MdiIcon name="close" :size="28" color="#fff" /></button>
          <span>{{ shortDate(viewing.created) ? new Date(viewing.created).toLocaleString() : '' }}</span>
          <div style="display: flex; gap: 12px">
            <button aria-label="Share" @click="sharePermissionDoc(viewing)"><MdiIcon name="share-variant" :size="24" color="#fff" /></button>
            <button aria-label="Delete" @click="remove(viewing)"><MdiIcon name="trash-can-outline" :size="24" color="#fff" /></button>
          </div>
        </div>
        <!-- below the bar, not under it, so the top of the document isn't covered -->
        <img class="full" :src="urls[viewing.id]" alt="Written permission" />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
}
.label {
  font-size: 12px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
}
.grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.slot {
  position: relative;
}
/* a 44 px target on the thumbnail's corner, the icon on a dark round backing so it shows on any photo */
.tile-del {
  position: absolute;
  top: 0;
  right: 0;
  width: 44px;
  height: 44px;
  border: 0;
  padding: 0;
  background: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
.tile-del::before {
  content: '';
  position: absolute;
  width: 32px;
  height: 32px;
  border-radius: 16px;
  background: rgba(0, 0, 0, 0.62);
}
.tile-del > * {
  position: relative;
}
.tile {
  width: 96px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  background: none;
  border: 0;
  padding: 0;
  -webkit-touch-callout: none;
  user-select: none;
}
.thumb {
  width: 96px;
  height: 96px;
  border-radius: 8px;
  background: var(--ch-soft-2);
  object-fit: cover;
}
.pdf {
  width: 96px;
  height: 96px;
  border-radius: 8px;
  background: var(--ch-danger-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 6px;
  box-sizing: border-box;
}
.pdf-name {
  font-size: 10px;
  text-align: center;
  overflow: hidden;
  max-height: 2.6em;
}
.date {
  font-size: 10px;
  color: var(--ch-sub);
  text-align: center;
}
.buttons {
  display: flex;
  gap: 8px;
}
.buttons > * {
  flex: 1;
  padding-left: 8px;
  padding-right: 8px;
}
.viewer {
  position: fixed;
  inset: 0;
  z-index: 50000;
  background: #000;
  display: flex;
  flex-direction: column;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.viewer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(env(safe-area-inset-top, 0px) + 8px) 16px 12px;
  color: #fff;
  font-size: 13px;
}
.viewer-bar button {
  background: none;
  border: 0;
  padding: 0;
  min-width: 44px;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.full {
  flex: 1;
  min-height: 0;
  object-fit: contain;
  width: 100%;
}
</style>
