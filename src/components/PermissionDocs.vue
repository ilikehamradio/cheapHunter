<script setup lang="ts">
import { Capacitor } from '@capacitor/core';
import { Camera, MediaTypeSelection, type MediaResult } from '@capacitor/camera';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { ref, watch } from 'vue';
import { confirmDialog, showAlert } from '../composables/dialogs';
import { addPermissionDoc, deletePermissionDoc, listPermissionDocs, sharePermissionDoc, type PermissionDoc } from '../lib/markups';
import { displayUrl } from '../lib/platform/files';
import MdiIcon from './ui/MdiIcon.vue';
import UiButton from './ui/UiButton.vue';

/**
 * Written-permission attachments for a parcel: photo of a signed slip, a screenshot
 * of an email/text, or a PDF. Stored in app storage, so they're available offline.
 */
const props = defineProps<{ featureKey: string; owner: string | null }>();
const emit = defineEmits<{ change: [] }>();
const docs = ref<PermissionDoc[]>([]);
const urls = ref<Record<string, string>>({});
const viewing = ref<PermissionDoc | null>(null);
const busy = ref(false);
const isPdf = (d: PermissionDoc) => d.mime === 'application/pdf';

async function load() {
  docs.value = await listPermissionDocs(props.featureKey);
  for (const d of docs.value) if (!isPdf(d) && !urls.value[d.id]) urls.value[d.id] = await displayUrl(d.uri, d.mime);
}
watch(() => props.featureKey, load, { immediate: true });

type Item = { blob?: Blob; path?: string; mime?: string | null; name?: string | null };
async function attach(items: Item[]) {
  if (!items.length) return;
  busy.value = true;
  try {
    for (const it of items) await addPermissionDoc(props.featureKey, props.owner, it);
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
const cancelled = (e: any) => /cancel/i.test(String(e?.message ?? e));

async function takePhoto() {
  try {
    const r = await Camera.takePhoto({ quality: 85, correctOrientation: true });
    await attach([await fromMedia(r)]);
  } catch (e: any) {
    if (!cancelled(e)) await showAlert('Camera', `Couldn't take a photo: ${e?.message ?? e}. Allow camera access in ${Capacitor.getPlatform() === 'ios' ? 'Settings → Cheap Hunter' : 'Android Settings → Apps → Cheap Hunter'}.`);
  }
}
async function pickImages() {
  try {
    const { results } = await Camera.chooseFromGallery({ mediaType: MediaTypeSelection.Photo, allowMultipleSelection: true, limit: 10, quality: 90 });
    await attach(await Promise.all(results.map(fromMedia)));
  } catch (e: any) {
    if (!cancelled(e)) await showAlert('Photos', `Couldn't open your photos: ${e?.message ?? e}`);
  }
}
async function pickPdf() {
  try {
    const { files } = await FilePicker.pickFiles({ types: ['application/pdf'], limit: 1 });
    await attach(files.map((f) => ({ path: f.path, blob: f.blob, mime: 'application/pdf', name: f.name })));
  } catch (e: any) {
    if (!cancelled(e)) await showAlert('Could not open file', e?.message ?? String(e));
  }
}

async function remove(d: PermissionDoc) {
  if (!(await confirmDialog('Delete this document?', 'It will be removed from this phone.', 'Delete', true))) return;
  await deletePermissionDoc(d);
  viewing.value = null;
  await load();
  emit('change');
}

// long-press to delete
let pressTimer: ReturnType<typeof setTimeout> | undefined;
let longPressed = false;
function pressStart(d: PermissionDoc) {
  longPressed = false;
  pressTimer = setTimeout(() => {
    longPressed = true;
    void remove(d);
  }, 600);
}
const pressEnd = () => clearTimeout(pressTimer);
function open(d: PermissionDoc) {
  if (longPressed) return;
  if (isPdf(d)) void sharePermissionDoc(d);
  else viewing.value = d;
}
</script>

<template>
  <div class="wrap">
    <div class="label">Written permission</div>
    <div v-if="docs.length" class="grid">
      <button
        v-for="d in docs"
        :key="d.id"
        class="tile"
        :aria-label="isPdf(d) ? `PDF ${d.name ?? ''}` : 'Permission photo'"
        @click="open(d)"
        @touchstart.passive="pressStart(d)"
        @touchend="pressEnd"
        @touchmove.passive="pressEnd"
        @contextmenu.prevent="remove(d)"
      >
        <div v-if="isPdf(d)" class="pdf">
          <MdiIcon name="file-pdf-box" :size="34" color="#c62828" />
          <span class="pdf-name">{{ d.name ?? 'PDF' }}</span>
        </div>
        <img v-else class="thumb" :src="urls[d.id]" alt="" />
        <span class="date">{{ new Date(d.created).toLocaleDateString() }}</span>
      </button>
    </div>
    <p v-else class="muted" style="margin: 0">
      Keep proof with you: photograph a signed permission slip, or attach a screenshot of the email or text. Saved on this phone, works offline.
    </p>
    <div class="buttons">
      <UiButton title="Camera" kind="secondary" icon="camera-outline" :loading="busy" @click="takePhoto" />
      <UiButton title="Photos" kind="secondary" icon="image-multiple-outline" :disabled="busy" @click="pickImages" />
      <UiButton title="PDF" kind="secondary" icon="file-pdf-box" :disabled="busy" @click="pickPdf" />
    </div>
    <div v-if="docs.length" class="muted" style="font-size: 12px">Tap to view · long-press to delete</div>

    <Teleport to="body">
      <div v-if="viewing" class="viewer">
        <div class="viewer-bar">
          <button aria-label="Close" @click="viewing = null"><MdiIcon name="close" :size="28" color="#fff" /></button>
          <span>{{ new Date(viewing.created).toLocaleString() }}</span>
          <div style="display: flex; gap: 22px">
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
}
.full {
  flex: 1;
  min-height: 0;
  object-fit: contain;
  width: 100%;
}
</style>
