<script setup lang="ts">
/**
 * Settings › Detection models, in the new pages: whether the server can spot animals, one button to download the
 * models (the server downloads and checks them itself), a progress bar with the time left, Stop, and the files.
 * Your own species model and the re-check after a model change open the server's usual page.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import { createModelsClient, FILE_WORDS, friendly, mb, percent, summary, timeLeft, type Models } from '../models';

const api = createModelsClient(origin());
const data = ref<Models | null>(null);
const error = ref('');
const note = ref('');
const busy = ref('');
let open = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let samples: [number, number][] = [];

const sum = computed(() => (data.value ? summary(data.value) : null));
const running = computed(() => data.value?.job.state === 'running');
const left = ref('');

function show(m: Models) {
  data.value = m;
  error.value = '';
  if (m.job.state === 'running') {
    const now = Date.now() / 1000;
    samples = [...samples, [now, m.job.done] as [number, number]].filter((s) => now - s[0] < 30);
    left.value = m.job.checking && percent(m) >= 99 ? 'checking the files…' : timeLeft(samples, m.job.done, m.job.total);
  } else samples = [];
  clearTimeout(timer);
  if (open && (m.job.state === 'running' || m.loading)) timer = setTimeout(refresh, m.job.state === 'running' ? 1000 : 3000);
}
async function refresh() {
  if (!open) return;
  try {
    show(await api.get());
  } catch (e) {
    if (!data.value) error.value = explainError(e);
    clearTimeout(timer);
    if (open && data.value) timer = setTimeout(refresh, 5000);
  }
}
onIonViewWillEnter(() => {
  open = true;
  void refresh();
});
onIonViewDidLeave(() => {
  open = false;
  clearTimeout(timer);
});

async function act(what: 'download' | 'stop' | 'check') {
  if (busy.value) return;
  busy.value = what;
  note.value = '';
  try {
    const m = await api[what]();
    show(m);
    if (what === 'check') note.value = m.files.every((f) => f.state === 'ok') ? 'Checked: the files match the release.' : m.files.some((f) => f.state === 'other') ? 'Checked: a file isn’t the release’s (your own copy, or damaged).' : 'Checked the files.';
  } catch (e) {
    note.value = what === 'download' && e instanceof HttpError && e.detail ? friendly(e.detail) : explainError(e);
  } finally {
    busy.value = '';
  }
}
const router = useIonRouter();
const speciesPage = () => router.push('/settings/models/species');
</script>

<template>
  <AppPage title="Detection models">
    <p v-if="error" class="err" role="alert" data-test="models-error">{{ error }}</p>
    <template v-if="data && sum">
      <UiCols>
        <UiSection title="Animal-spotting models">
          <div class="block">
            <template v-if="running">
              <div class="headline">
                <b>Downloading…</b>
                <span class="num" data-test="models-pct">{{ percent(data) }}%</span>
              </div>
              <progress max="100" :value="percent(data)" aria-label="Download progress" />
              <p class="hint" data-test="models-left">{{ mb(data.job.done) }} of {{ mb(data.job.total) }} · {{ left }}</p>
              <p class="hint">You can leave this page: the server keeps downloading, and starts using the models by itself.</p>
            </template>
            <template v-else>
              <div class="headline">
                <b :class="{ good: sum.ok }" data-test="models-state">{{ sum.title }}</b>
              </div>
              <p class="say" data-test="models-body">{{ sum.body }}</p>
              <p v-if="data.job.state === 'error' || data.job.state === 'cancelled'" class="bad" role="alert" data-test="models-failed">{{ friendly(data.job.error) }}</p>
              <p v-else-if="data.job.state === 'done' && data.species" class="hint">Downloaded and checked. New photos are being looked at now.</p>
            </template>
            <div v-if="running || sum.button" class="btns">
              <UiButton v-if="running" title="Stop" kind="secondary" :loading="busy === 'stop'" data-test="models-stop" @click="act('stop')" />
              <UiButton v-else :title="sum.button" icon="download" :loading="busy === 'download'" data-test="models-download" @click="act('download')" />
            </div>
            <p v-if="note" class="hint ok" role="status" data-test="models-note">{{ note }}</p>
          </div>
        </UiSection>
        <template #more>
          <UiSection title="The files">
            <div v-for="f in data.files" :key="f.name" class="file" data-test="models-file">
              <div class="body">
                <div class="name">{{ f.what || f.name }}</div>
                <div class="sub">{{ f.name }} · {{ mb(f.size) }}</div>
              </div>
              <span class="state" :class="f.state">{{ FILE_WORDS[f.state] }}</span>
            </div>
            <div v-if="!running" class="block">
              <UiButton title="Check the files" kind="secondary" :loading="busy === 'check'" data-test="models-check" @click="act('check')" />
            </div>
          </UiSection>
          <p class="foot">
            Made by Microsoft AI for Good Lab (MegaDetector, Apache-2.0) and the Imageomics Institute (BioCLIP 2, MIT)<template v-if="data.embedder">. Telling species apart with: {{ data.embedder }}</template>. The server downloads them from this project’s GitHub releases and checks every file before using it. Nothing about you, your location or your photos is sent.
          </p>
          <UiSection title="More">
            <UiRow label="Species model and re-check" sub="Your own species model, and checking photos again" icon="cog-outline" data-test="models-species" @click="speciesPage" />
          </UiSection>
        </template>
      </UiCols>
    </template>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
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
.bad {
  margin: 10px 0 0;
  font-size: 14px;
  color: var(--ch-danger);
}
.hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.ok {
  font-size: 14px;
  color: var(--ch-ink);
}
.btns {
  display: flex;
  gap: 10px;
  margin-top: 12px;
}
.file {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.file .body {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 15px;
}
.sub {
  font-size: 12px;
  color: var(--ch-sub);
  overflow-wrap: anywhere;
}
.state {
  flex: none;
  font-size: 13px;
  color: var(--ch-sub);
}
.state.ok,
.state.unchecked {
  color: var(--ch-brand-ink);
}
.foot {
  margin: 10px 20px 0;
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
