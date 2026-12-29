<script setup lang="ts">
/**
 * Settings › Sync photos with storage. One button checks the storage (it is only listed, never
 * changed); then the numbers on the right, which camera each folder is, exactly what Sync now will do, and Sync now.
 * Removing photos from the server's list asks first.
 */
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { useUnsaved } from '../../composables/unsaved';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import SettingRow from '../parts/SettingRow.vue';
import { createSyncClient, effectLines, firstPicks, folderChoices, found, lastLine, removesAll, syncEffects, type Check, type SyncPlace } from '../sync';

const api = createSyncClient(origin());
const c = ref<Check | null>(null);
const picks = ref<Record<string, string>>({});
const error = ref('');
const note = ref('');
const busy = ref('');
const asking = ref(false);
const yesAll = ref(false);
/** With more than one place for photos: which one to check (the default one unless picked). */
const places = ref<SyncPlace[]>([]);
const place = ref('');
/** Also make the newest photos' small pictures right after the check (the server does unless told not to). */
const thumbs = ref(true);
/** Which list of file names is open under "What the check found". */
const listOpen = ref<'' | 'missing' | 'changed'>('');
const checkedName = computed(() => (places.value.length > 1 ? (places.value.find((p) => p.id === c.value?.storage)?.name ?? '') : ''));
let open = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const effects = computed(() => (c.value?.canSync ? syncEffects(c.value, picks.value) : null));
const lines = computed(() => (effects.value ? effectLines(effects.value) : []));
const all = computed(() => !!c.value && removesAll(c.value));
const removes = computed(() => !!effects.value && (effects.value.removed > 0 || effects.value.gone.length > 0));

useUnsaved(
  () => {
    if (!c.value?.canSync) return false;
    const first = firstPicks(c.value);
    return Object.keys(first).some((k) => picks.value[k] !== first[k]);
  },
  () => c.value && (picks.value = firstPicks(c.value)),
);
async function refresh() {
  if (!open) return;
  clearTimeout(timer);
  try {
    const was = c.value;
    const now = await api.get();
    if (!open) return;
    // the picks stay while the same check is on screen; a new check starts from the server's guess
    if (!was || was.state !== now.state || was.folders.length !== now.folders.length) picks.value = firstPicks(now);
    c.value = now;
    error.value = '';
    if (now.state === 'running') timer = setTimeout(refresh, 1500);
  } catch (e) {
    if (!c.value) error.value = explainError(e);
    else timer = setTimeout(refresh, 5000);
  }
}
onIonViewWillEnter(() => {
  open = true;
  void refresh();
  api
    .places()
    .then((p) => {
      places.value = p;
      if (!p.some((x) => String(x.id) === place.value)) place.value = p.length ? String((p.find((x) => x.isDefault) ?? p[0]).id) : '';
    })
    .catch(() => (places.value = [])); // no list: the server checks the default place
});
onIonViewDidLeave(() => {
  open = false;
  clearTimeout(timer);
  asking.value = false;
});

const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}.` : explainError(e));
async function run(what: 'start' | 'stop' | 'sync') {
  if (busy.value) return;
  busy.value = what;
  note.value = '';
  try {
    if (what === 'sync') await api.sync(picks.value, all.value && yesAll.value);
    else if (what === 'start') await api.start(places.value.length > 1 ? Number(place.value) || 0 : 0, thumbs.value);
    else await api.stop();
    asking.value = false;
    yesAll.value = false;
  } catch (e) {
    note.value = why(e);
  } finally {
    busy.value = '';
  }
  await refresh();
}
function syncNow() {
  if (removes.value && !asking.value) return void (asking.value = true);
  void run('sync');
}
</script>

<template>
  <AppPage title="Sync photos with storage">
    <p v-if="error" class="err" role="alert" data-test="sync-error">{{ error }}</p>
    <template v-if="c">
      <UiCols>
        <UiSection title="Check your storage">
          <div class="block">
            <p class="say">Moved, renamed or deleted photos in your storage? The server compares its list with what’s there now. Your storage is only read, never changed.</p>
            <template v-if="c.state === 'running'">
              <div class="headline">
                <b data-test="sync-doing">{{ c.doing }}</b>
                <span v-if="c.percent !== null" class="num">{{ c.percent }}%</span>
              </div>
              <progress v-if="c.percent !== null" max="100" :value="c.percent" aria-label="Progress" />
              <progress v-else aria-label="Working" />
              <div v-if="c.canStop" class="btns">
                <UiButton title="Stop" kind="secondary" :loading="busy === 'stop'" data-test="sync-stop" @click="run('stop')" />
              </div>
            </template>
            <template v-else>
              <p v-if="lastLine(c)" class="last" :class="{ bad: c.state === 'failed' }" role="status" data-test="sync-last">{{ lastLine(c) }}</p>
              <p v-if="checkedName && c.state !== 'idle'" class="which" data-test="sync-checked">Checked: {{ checkedName }}</p>
            <label v-if="places.length > 1" class="place">Which storage to check
                <select v-model="place" data-test="sync-place">
                <option v-for="p in places" :key="p.id" :value="String(p.id)">{{ p.name }}{{ p.isDefault ? ' (default storage)' : '' }}</option>
                </select>
              </label>
              <label class="tick"><input v-model="thumbs" type="checkbox" data-test="sync-thumbs" /><span>Also make small pictures of the newest photos now</span></label>
              <div class="btns">
                <UiButton :title="c.state === 'idle' ? 'Check my storage' : 'Check again'" :kind="c.canSync ? 'secondary' : 'primary'" icon="refresh" :loading="busy === 'start'" data-test="sync-check" @click="run('start')" />
              </div>
            </template>
            <p v-if="note" class="last bad" role="alert" data-test="sync-note">{{ note }}</p>
          </div>
        </UiSection>

        <template v-if="c.state === 'done'">
          <UiSection title="What the check found">
            <div v-for="r in found(c)" :key="r.label" class="fact" data-test="sync-fact">
              <span>{{ r.label }}</span>
              <b>{{ r.value }}</b>
            </div>
            <div v-if="c.missingPaths.length || c.changedPaths.length" class="lists">
              <div class="btns">
                <UiButton v-if="c.missingPaths.length" :title="listOpen === 'missing' ? 'Hide the list' : 'Which are no longer in storage?'" kind="ghost" data-test="sync-list-missing" @click="listOpen = listOpen === 'missing' ? '' : 'missing'" />
                <UiButton v-if="c.changedPaths.length" :title="listOpen === 'changed' ? 'Hide the list' : 'Which changed size?'" kind="ghost" data-test="sync-list-changed" @click="listOpen = listOpen === 'changed' ? '' : 'changed'" />
              </div>
              <template v-if="listOpen">
                <ul class="paths" data-test="sync-paths">
                  <li v-for="p in listOpen === 'missing' ? c.missingPaths : c.changedPaths" :key="p">{{ p }}</li>
                </ul>
                <p v-if="(listOpen === 'missing' ? c.missing : c.changed) > (listOpen === 'missing' ? c.missingPaths : c.changedPaths).length" class="hint">The first {{ (listOpen === 'missing' ? c.missingPaths : c.changedPaths).length.toLocaleString('en-US') }} are listed.</p>
              </template>
            </div>
            <p v-if="c.error" class="pad bad">Couldn’t sync: {{ c.error }}</p>
            <p v-if="!c.canSync" class="pad hint" data-test="sync-old">This check is too old to sync from, or the photo source changed since. Check again.</p>
          </UiSection>
        </template>

        <template #more>
          <template v-if="c.state === 'done' && c.canSync">
            <UiSection v-if="c.folders.length" title="Which camera is each folder?">
              <SettingRow v-for="f in c.folders" :key="f.folder" :label="f.name" :sub="`${f.files.toLocaleString('en-US')} photos, ${f.new.toLocaleString('en-US')} new`" data-test="sync-folder">
                <select v-model="picks[f.folder]" class="ch-select pick" :aria-label="`Camera for ${f.name}`" @change="asking = false">
                  <option v-for="o in folderChoices(c, f)" :key="o.value" :value="o.value">{{ o.label }}</option>
                </select>
              </SettingRow>
              <p class="pad hint">Each folder at the top of your storage is one camera. Pick a camera that’s here already to keep its settings and results.<template v-if="c.foldersMore"> {{ c.foldersMore.toLocaleString('en-US') }} more folders aren’t listed; they keep the camera named like the folder.</template></p>
            </UiSection>

            <UiSection title="Sync now will do this">
              <div class="block">
                <ul v-if="lines.length" class="fx" data-test="sync-effects">
                  <li v-for="l in lines" :key="l">{{ l }}</li>
                </ul>
                <p v-else class="say flush" data-test="sync-nothing">Everything already matches: Sync now changes nothing.</p>
              </div>
              <SettingRow v-if="all" label="Remove them all" :sub="`Your storage has none of the ${c.missing.toLocaleString('en-US')} photos the server knows. Check first that the photo source is the right folder.`" tappable data-test="sync-all" @tap="yesAll = !yesAll">
                <UiSwitch :model-value="yesAll" label="Remove them all" @update:model-value="(on) => (yesAll = on)" />
              </SettingRow>
              <div class="block">
                <div v-if="asking" class="ask" data-test="sync-ask">
                  <p>This removes photos or cameras from the server’s list, with their sightings. Your storage isn’t changed.</p>
                  <div class="btns">
                    <UiButton title="Yes, sync now" kind="danger" :loading="busy === 'sync'" data-test="sync-yes" @click="run('sync')" />
                    <UiButton title="Cancel" kind="ghost" data-test="sync-no" @click="asking = false" />
                  </div>
                </div>
                <div v-else class="btns">
                  <UiButton title="Sync now" :disabled="all && !yesAll" :loading="busy === 'sync'" data-test="sync-go" @click="syncNow" />
                </div>
              </div>
            </UiSection>
          </template>
        </template>
      </UiCols>
    </template>
  </AppPage>
</template>

<style scoped>
.tick {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 0 0 10px;
  font-size: 14px;
}
.tick input {
  margin-top: 3px;
}
.lists {
  padding: 4px 14px 10px;
}
.paths {
  margin: 10px 0 0;
  padding-left: 20px;
  font-size: 13px;
  color: var(--ch-sub);
  overflow-wrap: anywhere;
  max-height: 40vh;
  overflow-y: auto;
}
.which {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--ch-sub);
}
.place {
  display: block;
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--ch-sub);
}
.place select {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.block {
  padding: 12px 14px;
}
.say {
  margin: 0 0 12px;
  font-size: 14px;
}
.say.flush {
  margin: 0;
}
.headline {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.num {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
progress {
  display: block;
  width: 100%;
  height: 10px;
  margin: 10px 0 0;
  accent-color: var(--ch-brand);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.ask .btns,
.block > .btns:first-child {
  margin-top: 0;
}
.last {
  margin: 0;
  font-size: 14px;
}
.btns + .last {
  margin-top: 12px;
}
.bad {
  color: var(--ch-danger);
}
.fact {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 15px;
}
.fact b {
  font-variant-numeric: tabular-nums;
}
.pad {
  margin: 0;
  padding: 10px 14px;
  font-size: 14px;
}
.hint {
  font-size: 12px;
  color: var(--ch-sub);
}
.pick {
  max-width: 46vw;
}
.fx {
  margin: 0;
  padding-left: 18px;
  font-size: 14px;
}
.fx li + li {
  margin-top: 6px;
}
.ask {
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  font-size: 14px;
}
.ask p {
  margin: 0 0 12px;
}
</style>
