<script setup lang="ts">
/**
 * Settings › Photos & storage › Folders and cameras: each folder at the top of a storage is one camera. For
 * every folder: which camera it is (one that's here, or a new one named after the folder) and whether it is read.
 * One Save for the screen; it sends only the rows that changed.
 */
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { useUnsaved } from '../../composables/unsaved';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import TidyBox from '../parts/TidyBox.vue';
import { createPhotosClient, firstCamera, folderKey, folderPicks, NEW_CAMERA, normalizeFolders, type Folders } from '../photos';

const api = createPhotosClient(origin());
const data = ref<Folders | null>(null);
const picks = reactive<Record<string, { read: boolean; camera: string; name: string }>>({});
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const note = ref('');
const problem = ref('');
const noteGone = ref(false);
const noteBusy = ref(false);
/** "The place uploads go to changed": read. It stays if the server couldn't be told. */
async function noteOk() {
  if (noteBusy.value) return;
  noteBusy.value = true;
  try {
    await api.noteSeen();
    noteGone.value = true;
  } catch (e) {
    problem.value = explainError(e);
  } finally {
    noteBusy.value = false;
  }
}
let open = false;

function show(f: Folders) {
  data.value = f;
  for (const k of Object.keys(picks)) delete picks[k];
  for (const x of f.storages.flatMap((s) => s.folders)) picks[folderKey(x)] = { read: x.read, camera: firstCamera(x), name: '' };
}
const changed = computed(() => (data.value ? folderPicks(data.value, picks) : []));
useUnsaved(() => changed.value.length > 0, () => data.value && show(data.value));

async function load(fresh = false) {
  loading.value = true;
  try {
    const f = await api.folders(fresh);
    if (!open) return;
    show(f);
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
  } finally {
    loading.value = false;
  }
}
onIonViewWillEnter(() => {
  open = true;
  note.value = '';
  void load();
});
onIonViewDidLeave(() => (open = false));

async function save() {
  if (saving.value || !changed.value.length) return;
  saving.value = true;
  problem.value = '';
  note.value = '';
  try {
    const n = changed.value.length;
    show(await api.saveFolders(changed.value));
    note.value = `Saved ${n} ${n === 1 ? 'folder' : 'folders'}. New photos are checked for animals in the background.`;
  } catch (e) {
    problem.value = `Not saved. ${e instanceof HttpError && e.detail ? e.detail.replace(/^Not saved: /, '') : explainError(e)}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage title="Folders and cameras">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="folders-error">{{ error }}</p>
    <template v-if="data">
      <p class="lead">Each folder at the top of your storage is one camera. Pick a camera that’s here already to keep its settings and results.</p>
      <div v-if="data.note && !noteGone" class="card" data-test="folders-default-note">
        <p>{{ data.note }}</p>
        <div class="btns"><UiButton title="OK" kind="secondary" :loading="noteBusy" data-test="folders-default-ok" @click="noteOk" /></div>
      </div>
      <p v-if="data.waiting" class="lead bad" role="alert" data-test="folders-waiting">{{ data.waiting }}</p>
      <p v-if="data.fingerprints" class="lead" data-test="folders-fingerprints">Fingerprinting older photos so moved ones are recognized: {{ data.fingerprints.done.toLocaleString('en-US') }} of {{ data.fingerprints.total.toLocaleString('en-US') }}.</p>
      <UiSection v-for="s in data.storages" :key="s.id" :title="s.name">
        <p v-if="s.error" class="pad bad">{{ s.error }}</p>
        <div class="frows">
          <div v-for="f in s.folders" :key="f.folder" class="frow" :class="{ off: !picks[folderKey(f)]?.read }" :data-test="`folder-row-${f.folder}`">
            <div class="top">
              <div class="body">
                <div class="name">{{ f.name }}</div>
                <div class="sub">{{ f.photos.toLocaleString('en-US') }} {{ f.photos === 1 ? 'photo' : 'photos' }}<template v-if="f.waiting"> · waiting for its camera</template></div>
              </div>
              <UiSwitch :model-value="picks[folderKey(f)].read" :label="`Read ${f.name}`" @update:model-value="(on) => (picks[folderKey(f)].read = on)" />
            </div>
            <select v-if="picks[folderKey(f)].read" v-model="picks[folderKey(f)].camera" class="pick" :aria-label="`Camera for ${f.name}`" data-test="folder-camera">
              <option :value="NEW_CAMERA">New camera “{{ picks[folderKey(f)].name.trim() || f.newName || f.name }}”</option>
              <option v-for="c in data.cameras" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
            <input v-if="picks[folderKey(f)].read && picks[folderKey(f)].camera === NEW_CAMERA" v-model="picks[folderKey(f)].name" class="pick" type="text" maxlength="64" autocomplete="off" :placeholder="`Name it: ${f.newName || f.name}`" :aria-label="`Name of the new camera for ${f.name}`" data-test="folder-new-name" />
          </div>
        </div>
        <p v-if="!s.folders.length && !s.error" class="pad">No folders with photos here yet.</p>
        <p v-if="s.more" class="pad">{{ s.more.toLocaleString('en-US') }} more folders aren’t listed; they keep the camera named like the folder.</p>
        <TidyBox :storage="s" :cameras="data.cameras" @overview="(o) => show(normalizeFolders(o))" @reload="load(true)" />
      </UiSection>
      <p v-if="!data.storages.length" class="lead">No photo storage yet. Add it in Settings › Photos & storage.</p>
      <div class="foot">
        <p v-if="problem" class="bad" role="alert" data-test="folders-problem">{{ problem }}</p>
        <p v-if="note" class="said" role="status" data-test="folders-note">{{ note }}</p>
        <div class="btns">
          <UiButton title="Save" :disabled="!changed.length" :loading="saving" data-test="folders-save" @click="save" />
          <UiButton title="Look again" kind="ghost" icon="refresh" :disabled="saving" data-test="folders-fresh" @click="load(true)" />
        </div>
        
      </div>
    </template>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.lead {
  margin: 14px 20px 0;
  font-size: 14px;
  color: var(--ch-sub);
}
.card {
  margin: 14px 20px 0;
  padding: 12px 14px;
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card);
  font-size: 14px;
}
.card p {
  margin: 0 0 10px;
}
.frows {
  display: grid;
  align-items: start;
}
/* the server's wide pages: two folders to a row (a page this wide would else be one long column) */
@container page (min-width: 68.75em) {
  .frows:has(> :nth-child(2)) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}
.frow {
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.body {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 15px;
  overflow-wrap: anywhere;
}
.sub {
  font-size: 12px;
  color: var(--ch-sub);
}
.off .name {
  color: var(--ch-sub);
}
.pick {
  width: 100%;
  margin-top: 8px;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.pad {
  margin: 0;
  padding: 12px 14px;
  font-size: 14px;
  color: var(--ch-sub);
}
.bad {
  color: var(--ch-danger);
}
.foot {
  margin: 14px 20px 0;
  font-size: 14px;
}
.foot p {
  margin: 0 0 10px;
}
.btns {
  display: flex;
  gap: 10px;
}
.hint {
  margin-top: 12px !important;
  font-size: 12px;
  color: var(--ch-sub);
}
.spin {
  width: 18px;
  height: 18px;
  margin: 0 14px;
  border-radius: 50%;
  border: 2px solid var(--ch-line);
  border-top-color: var(--ch-brand);
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
