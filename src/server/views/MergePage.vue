<script setup lang="ts">
/**
 * Bring in results from another server, in the new pages: choose that server's backup, check it (nothing changes yet),
 * read what would come in, then bring it in. A progress bar shows while it runs; leaving the page doesn't stop it.
 */
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, ref, shallowRef } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { explainError } from '../../lib/forecastServer';
import { fileProblem } from '../access';
import { origin } from '../host';
import { createMergeClient, doneLine, HttpError, previewHead, previewLines, type MergeJob } from '../merge';
import SettingRow from '../parts/SettingRow.vue';

const api = createMergeClient(origin());
const job = ref<MergeJob | null>(null);
const file = shallowRef<File | null>(null);
const pass = ref('');
const unseen = ref(false);
const busy = ref('');
const problem = ref('');
let open = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const p = computed(() => (job.value?.state === 'idle' ? job.value.preview : null));
const canBring = computed(() => !!p.value && (p.value.match > 0 || (unseen.value && p.value.unseen > 0)));

function watch() {
  clearTimeout(timer);
  if (!open || job.value?.state !== 'running') return;
  timer = setTimeout(async () => {
    try {
      job.value = await api.get();
    } catch {
      // the next look tries again
    }
    watch();
  }, 1000);
}
onIonViewWillEnter(async () => {
  open = true;
  try {
    job.value = await api.get();
    watch();
  } catch (e) {
    problem.value = explainError(e);
  }
});
onIonViewDidLeave(() => {
  open = false;
  clearTimeout(timer);
  pass.value = '';
});

function picked(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0] ?? null;
  problem.value = '';
}
async function check() {
  if (busy.value) return;
  problem.value = fileProblem(file.value);
  if (problem.value || !file.value) return;
  busy.value = 'check';
  try {
    job.value = await api.check(file.value, pass.value);
    pass.value = '';
    unseen.value = false;
  } catch (e) {
    problem.value = e instanceof Error ? e.message : explainError(e);
  } finally {
    busy.value = '';
  }
}
async function bring() {
  if (busy.value || !job.value?.id || !canBring.value) return;
  busy.value = 'bring';
  problem.value = '';
  try {
    job.value = await api.apply(job.value.id, unseen.value);
    watch();
  } catch (e) {
    problem.value = `Couldn’t start. ${e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}.` : explainError(e)}`;
  } finally {
    busy.value = '';
  }
}
async function forget() {
  if (busy.value) return;
  busy.value = 'forget';
  try {
    await api.forget();
    job.value = await api.get();
    file.value = null;
  } catch (e) {
    problem.value = explainError(e);
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <AppPage title="Bring in results">
    <p class="lead">Already went through the same photos on another CheapHunter Forecast server, or an earlier install? Bring in what it found, so this server doesn’t check them all again. Only the results come in: this server keeps its own settings, access key, share keys and photo source.</p>

    <UiCols>
      <UiSection v-if="job?.state === 'running'" title="Bringing in the results">
        <div class="block" data-test="merge-running">
          <div class="headline">
            <b>Working…</b>
            <span v-if="job.total" class="num">{{ job.done.toLocaleString('en-US') }} of {{ job.total.toLocaleString('en-US') }}</span>
          </div>
          <progress v-if="job.total" :max="job.total" :value="job.done" aria-label="Progress" />
          <progress v-else aria-label="Working" />
          <p class="hint">You can leave this page: it keeps going on the server.</p>
        </div>
      </UiSection>

      <template v-else>
        <UiSection v-if="p" title="What would come in">
          <div class="block" data-test="merge-preview">
            <div class="headline"><b class="good">{{ previewHead(p) }}</b></div>
            <p class="say">{{ p.match ? 'They get their results from the file (animals, species and times) and aren’t checked here again.' : 'Nothing in this file is waiting to be checked here.' }} The file has {{ p.inFile.toLocaleString('en-US') }} {{ p.inFile === 1 ? 'photo' : 'photos' }}.</p>
            <ul v-if="previewLines(p).length" class="fx">
              <li v-for="l in previewLines(p)" :key="l">{{ l }}</li>
            </ul>
          </div>
          <SettingRow v-if="p.unseen" label="Also add the photos this server hasn’t found yet" :sub="`${p.unseen.toLocaleString('en-US')} ${p.unseen === 1 ? 'photo' : 'photos'}, added as already checked. Only if your photo source holds the very same files.`" tappable data-test="merge-unseen" @tap="unseen = !unseen">
            <UiSwitch :model-value="unseen" label="Also add the photos this server hasn’t found yet" @update:model-value="(on) => (unseen = on)" />
          </SettingRow>
          <div class="block">
            <p class="hint top0">Running this twice changes nothing the second time.</p>
            <p v-if="problem" class="bad" role="alert" data-test="merge-problem">{{ problem }}</p>
            <div class="btns">
              <UiButton title="Bring in the results" :disabled="!canBring" :loading="busy === 'bring'" data-test="merge-bring" @click="bring" />
              <UiButton title="Cancel" kind="ghost" :loading="busy === 'forget'" data-test="merge-cancel" @click="forget" />
            </div>
          </div>
        </UiSection>

        <UiSection v-else title="The other server’s backup">
          <div class="block">
            <p v-if="job?.state === 'done'" class="say done" role="status" data-test="merge-done">{{ doneLine(job) }}</p>
            <p v-if="job?.state === 'failed'" class="bad" role="alert" data-test="merge-failed">{{ job.error ? `${job.error[0].toUpperCase()}${job.error.slice(1)}` : 'Couldn’t bring the results in.' }}</p>
            <input class="file" type="file" aria-label="That server’s backup file" :disabled="!!busy" data-test="merge-file" @change="picked" />
            <input v-model="pass" class="ch-input gap" type="password" autocomplete="off" maxlength="1024" aria-label="Backup password" placeholder="Backup password (if it has one)" data-test="merge-pass" />
            <p v-if="problem" class="bad" role="alert" data-test="merge-problem">{{ problem }}</p>
            <div class="btns">
              <UiButton title="Check the file" icon="upload" :loading="busy === 'check'" data-test="merge-check" @click="check" />
              <span v-if="busy === 'check'" class="hint" role="status">Uploading and comparing… this can take a minute.</span>
            </div>
            <p class="hint">Checking changes nothing. You see what would come in before anything does.</p>
          </div>
        </UiSection>
      </template>
    </UiCols>
  </AppPage>
</template>

<style scoped>
.lead {
  margin: 14px 20px 0;
  font-size: 14px;
  color: var(--ch-sub);
}
.block {
  padding: 12px 14px;
}
.headline {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 16px;
}
.good {
  color: var(--ch-brand-ink);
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
.say {
  margin: 8px 0 0;
  font-size: 14px;
}
.say.done {
  margin: 0 0 12px;
}
.fx {
  margin: 10px 0 0;
  padding-left: 18px;
  font-size: 14px;
}
.fx li + li {
  margin-top: 6px;
}
.hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.top0 {
  margin: 0 0 12px;
}
.bad {
  margin: 0 0 12px;
  font-size: 14px;
  color: var(--ch-danger);
}
.file {
  display: block;
  width: 100%;
  font: inherit;
  font-size: 14px;
  color: var(--ch-ink);
}
.gap {
  margin: 12px 0;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.btns .hint {
  margin: 0;
}
</style>
