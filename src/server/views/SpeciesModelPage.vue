<script setup lang="ts">
/**
 * Settings › Detection models › Species model and re-check, in the new pages. Which species model labels new photos,
 * installing your own, relabeling photos another model labeled, and the re-check after the model changed: progress
 * with Pause, which photos are checked (with what that would read before it's used), what changed and Undo.
 * Each change saves at once; a file is sent once and its contents are never shown.
 */
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import CropThumb from '../parts/CropThumb.vue';
import { BELOW, belowLabel, createSpeciesClient, modelFileProblem, runLine, type Change, type Labels, type Recheck } from '../species';

const api = createSpeciesClient(origin());
const labels = ref<Labels | null>(null);
const rc = ref<Recheck | null>(null);
const loading = ref(false);
const error = ref('');
const busy = ref('');
const note = ref('');
const problem = ref('');
const asking = ref('');
const picker = ref<HTMLInputElement | null>(null);
const below = ref(60);
const estimate = ref('');
const lists = reactive<Record<string, { items: Change[]; total: number }>>({});
let open = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}${/[.!?]$/.test(e.detail) ? '' : '.'}` : e instanceof Error && /^Not installed/.test(e.message) ? e.message : explainError(e));

async function load(quiet = false) {
  clearTimeout(timer);
  if (!quiet) loading.value = true;
  try {
    const [l, r] = await Promise.all([api.labels(), api.recheck().catch(() => null)]);
    if (!open) return;
    labels.value = l;
    if (r && (!rc.value || rc.value.below !== r.below)) {
      below.value = r.below;
      void look();
    }
    rc.value = r;
    error.value = '';
  } catch (e) {
    if (!quiet || !labels.value) error.value = explainError(e);
  } finally {
    loading.value = false;
  }
  // keeps up with work in the background
  if (open && (labels.value?.relabeling || (rc.value?.job && !rc.value.job.paused))) timer = setTimeout(() => load(true), 4000);
}
onIonViewWillEnter(() => {
  open = true;
  note.value = '';
  problem.value = '';
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  clearTimeout(timer);
  asking.value = '';
});

/** One change at a time: a small spinner on its button, the answer in one line, the screen read again. */
async function run(key: string, fn: () => Promise<string>) {
  if (busy.value) return;
  busy.value = key;
  problem.value = '';
  note.value = '';
  try {
    note.value = await fn();
    asking.value = '';
    await load(true);
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}

function chosen(e: Event) {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  input.value = '';
  if (!f) return;
  const p = modelFileProblem(f);
  if (p) return void ((problem.value = p), (note.value = ''));
  void run('install', async () => {
    labels.value = await api.install(f);
    return 'Installed your species model. Your photos are being labeled again with it.';
  });
}
const relabel = () => run('relabel', async () => ((labels.value = await api.relabel()), 'Relabeling with this server’s species model.'));
const pause = (on: boolean) => run('pause', async () => (await api.pause(on), on ? 'Paused. It carries on where it stopped when you press Resume.' : 'Carrying on.'));
const dismiss = () => run('dismiss', async () => (await api.dismiss(), ''));
const useBelow = () => run('below', async () => (await api.useBelow(below.value), 'Saved. The check goes on with this setting.'));
const undo = (job: string) =>
  run(`undo:${job}`, async () => {
    const n = await api.undo(job);
    delete lists[job];
    return `Put back the labels in ${n.toLocaleString('en-US')} ${n === 1 ? 'photo' : 'photos'}.`;
  });
async function look() {
  estimate.value = '';
  const v = below.value;
  try {
    const line = await api.estimate(v);
    if (v === below.value) estimate.value = line;
  } catch {
    // the estimate is a courtesy
  }
}
async function show(job: string) {
  if (lists[job]) return void delete lists[job];
  if (busy.value) return;
  busy.value = `list:${job}`;
  problem.value = '';
  try {
    lists[job] = await api.changes(job);
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <AppPage title="Species model">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="species-error">{{ error }}</p>
    <template v-if="labels">
      <p v-if="note" class="said" role="status" data-test="species-note">{{ note }}</p>
      <p v-if="problem" class="err" role="alert" data-test="species-problem">{{ problem }}</p>

      <div v-if="rc?.notice" class="card" data-test="recheck-notice">
        <p><b>Your server now tells species apart with {{ rc.notice.name }}.</b> Photos it was already sure of keep their labels; the ones {{ rc.notice.from }} was less sure of are being checked again. Your own fixes are never changed.</p>
        <div class="btns"><UiButton title="OK, got it" kind="secondary" :loading="busy === 'dismiss'" data-test="recheck-dismiss" @click="dismiss" /></div>
      </div>

      <UiCols>
        <UiSection title="Species model">
          <div class="row" data-test="species-inuse">
            <span class="lab">In use</span>
            <b class="val">{{ labels.inUse }}</b>
          </div>
          <div class="acts">
            <p v-if="labels.idle" class="warn" data-test="species-idle">{{ labels.idle }}</p>
            <p v-if="labels.relabeling" class="hint" role="status" data-test="species-relabeling">Updating animal labels in the background…</p>
            <input ref="picker" type="file" accept=".json,application/json" hidden tabindex="-1" data-test="species-file" @change="chosen" />
            <div class="btns"><UiButton title="Install your own model" kind="secondary" icon="upload" :loading="busy === 'install'" data-test="species-install" @click="picker?.click()" /></div>
            <p class="hint">A classifier.json you made with the export tools, for this server’s models. The one it replaces is kept, and your photos are labeled again with the new one. It stays on your server. You’re responsible for the model you install.</p>
          </div>
        </UiSection>

        <div v-if="labels.otherPhotos" class="card" data-test="species-other">
          <p>{{ labels.otherPhotos.toLocaleString('en-US') }} {{ labels.otherPhotos === 1 ? 'photo was' : 'photos were' }} labeled by a different species model than this server has. Install that model above to keep them the same, or relabel them all with this server’s model.</p>
          <div v-if="asking === 'relabel'" class="ask">
            <p>Relabel every one of them with this server’s model? Labels that came from the other model are replaced. Your own fixes stay.</p>
            <div class="btns">
              <UiButton title="Relabel them" :loading="busy === 'relabel'" data-test="species-relabel-yes" @click="relabel" />
              <UiButton title="Cancel" kind="ghost" @click="asking = ''" />
            </div>
          </div>
          <div v-else class="btns"><UiButton title="Relabel with this server’s model" kind="secondary" data-test="species-relabel" @click="asking = 'relabel'" /></div>
        </div>
        <p v-if="rc && !rc.job && !rc.notice && !rc.runs.length" class="lead" data-test="recheck-none">No photos are being checked again. That starts by itself when the species model changes.</p>
        <template #more>
          <template v-if="rc">
            <UiSection v-if="rc.job" title="Checking photos again">
              <div class="acts" data-test="recheck-job">
                <p><b>{{ rc.job.title }}</b></p>
                <div class="prog">
                  <div class="bar" role="progressbar" aria-label="Re-check progress" :aria-valuenow="rc.job.percent" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: `${rc.job.percent}%` }" /></div>
                  <b class="pct">{{ rc.job.percent }}%</b>
                </div>
                <p class="hint">{{ rc.job.line }}</p>
                <p class="hint">It runs in the background, after any new photos. Your own fixes are never changed.</p>
                <div class="btns"><UiButton :title="rc.job.paused ? 'Resume' : 'Pause'" kind="secondary" :loading="busy === 'pause'" data-test="recheck-pause" @click="pause(!rc.job.paused)" /></div>
              </div>
            </UiSection>

            <UiSection v-if="rc.job?.expert || rc.notice" title="Which photos are checked again">
              <div class="acts">
                <p class="hint first">Animals the old model was less sure of than this are read again with the new one. Higher checks more photos and takes longer.</p>
                <select v-model.number="below" class="pick" aria-label="Which photos are checked again" data-test="recheck-below" @change="look">
                  <option v-for="v in BELOW" :key="v" :value="v">{{ belowLabel(v) }}</option>
                </select>
                <p v-if="estimate" class="hint" aria-live="polite" data-test="recheck-estimate">{{ estimate }}</p>
                <div class="btns"><UiButton title="Use this" kind="secondary" :disabled="below === rc.below" :loading="busy === 'below'" data-test="recheck-use" @click="useBelow" /></div>
              </div>
            </UiSection>

            <UiSection v-if="rc.runs.length" title="What changed">
              <div v-for="r in rc.runs" :key="r.job" class="acts run" data-test="recheck-run">
                <p><b>{{ r.when }}</b></p>
                <p>{{ runLine(r) }}</p>
                <div v-if="asking === `undo:${r.job}`" class="ask">
                  <p>Put back the labels this check changed? Your own fixes stay as they are.</p>
                  <div class="btns">
                    <UiButton title="Put them back" kind="danger" :loading="busy === `undo:${r.job}`" data-test="recheck-undo-yes" @click="undo(r.job)" />
                    <UiButton title="Cancel" kind="ghost" @click="asking = ''" />
                  </div>
                </div>
                <div v-else class="btns">
                  <UiButton :title="lists[r.job] ? 'Hide them' : 'Show them'" kind="secondary" :loading="busy === `list:${r.job}`" data-test="recheck-show" @click="show(r.job)" />
                  <UiButton v-if="!r.undone" title="Undo this check" kind="ghost" data-test="recheck-undo" @click="asking = `undo:${r.job}`" />
                </div>
                <template v-if="lists[r.job]">
                  <ul class="changes" data-test="recheck-changes">
                    <li v-for="c in lists[r.job].items" :key="c.det">
                      <CropThumb :small="api.cropUrl(c.det)" :whole="api.wholeUrl(c.det)" :label="`See the whole photo: ${c.was} to ${c.now}`" data-test="recheck-photo" />
                      <span><s>{{ c.was }}</s> → <b>{{ c.now }}</b><small v-if="c.note">{{ c.note }}</small></span>
                    </li>
                  </ul>
                  <p v-if="!lists[r.job].items.length" class="hint">Nothing to show for this check.</p>
                  <p v-if="lists[r.job].total > lists[r.job].items.length" class="hint">Showing the newest {{ lists[r.job].items.length }} of {{ lists[r.job].total.toLocaleString('en-US') }}.</p>
                </template>
              </div>
            </UiSection>
          </template>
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
.said {
  margin: 12px 20px 0;
  color: var(--ch-brand-ink);
}
.lead {
  margin: 14px 20px 0;
  font-size: 14px;
  color: var(--ch-sub);
}
.card {
  margin: 14px 16px 0;
  padding: 14px;
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card);
  font-size: 14px;
}
.card p,
.acts p {
  margin: 0 0 10px;
}
.row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.lab {
  font-size: 12px;
  color: var(--ch-sub);
}
.val {
  font-size: 15px;
}
.acts {
  padding: 12px 14px;
  font-size: 14px;
}
.run + .run {
  border-top: 1px solid var(--ch-line);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.hint {
  margin-top: 10px !important;
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.first {
  margin-top: 0 !important;
}
.warn {
  color: var(--ch-accent);
}
.ask p {
  font-weight: 600;
}
.prog {
  display: flex;
  align-items: center;
  gap: 12px;
}
.bar {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: var(--ch-control);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--ch-brand);
}
.pct {
  flex: none;
  font-size: 15px;
}
.pick {
  width: 100%;
  margin-bottom: 4px;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.changes {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}
.changes li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 0;
}
.changes small {
  display: block;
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
