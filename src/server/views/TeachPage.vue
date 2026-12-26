<script setup lang="ts">
/**
 * Teach, in the new pages: tap what each animal is (deer first, the ones the server is least sure of), then train on
 * the server. A label is saved at once and the next animal shows; Undo takes the last one back. The crops come from
 * your own photos and stay on this server. Missing models are named, with a button to get them.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiEmpty from '../../components/ui/UiEmpty.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import { advice, barWidth, BUTTONS, createTeachClient, headLine, nameOf, otherCounts, type Crop, type Teach } from '../teach';

const router = useIonRouter();
const api = createTeachClient(origin());
const t = ref<Teach | null>(null);
const cur = ref<Crop | null>(null);
const error = ref('');
const noModels = ref(false);
const note = ref('');
const saving = ref('');
const training = ref(false);
const asking = ref(false);
const other = ref('');
let queue: Crop[] = [];
const last = ref<Crop[]>([]);
let open = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const BARS = [
  { key: 'buck', label: 'Bucks' },
  { key: 'doe', label: 'Does' },
  { key: 'fawn', label: 'Fawns' },
];
const others = computed(() => (t.value ? otherCounts(t.value) : ''));

function fail(e: unknown) {
  if (e instanceof HttpError && e.status === 409) noModels.value = true;
  else error.value = explainError(e);
}
async function advance() {
  if (!queue.length) {
    const seen = new Set(last.value.map((x) => x.id));
    queue = (await api.next()).filter((c) => !seen.has(c.id));
  }
  cur.value = queue.shift() ?? null;
}
function watch() {
  clearTimeout(timer);
  if (!open || !t.value?.relabeling) return;
  timer = setTimeout(async () => {
    try {
      t.value = await api.get();
    } catch {
      // the next look tries again
    }
    watch();
  }, 3000);
}
async function load() {
  error.value = '';
  noModels.value = false;
  try {
    t.value = await api.get();
    queue = [];
    await advance();
    watch();
  } catch (e) {
    fail(e);
  }
}
onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  clearTimeout(timer);
  asking.value = false;
});

/** A tap on a label: saved at once (a small spinner on that button), then the next animal. */
async function tap(label: string) {
  const c = cur.value;
  if (!c || saving.value || !label) return;
  saving.value = label;
  note.value = '';
  try {
    t.value = await api.label(c.id, label);
    last.value = [...last.value, c].slice(-20);
    await advance();
  } catch (e) {
    note.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = '';
    other.value = '';
  }
}
async function undo() {
  const x = last.value[last.value.length - 1];
  if (!x || saving.value) return;
  saving.value = 'undo';
  note.value = '';
  try {
    t.value = await api.unlabel(x.id);
    last.value = last.value.slice(0, -1);
    if (cur.value) queue.unshift(cur.value);
    cur.value = x;
  } catch (e) {
    note.value = `Not undone. ${explainError(e)}`;
  } finally {
    saving.value = '';
  }
}
const trainNote = ref('');
async function train() {
  if (training.value) return;
  training.value = true;
  trainNote.value = '';
  try {
    t.value = await api.train();
    trainNote.value = 'Trained. Your photos are being labeled again with what it learned.';
    watch();
  } catch (e) {
    trainNote.value = `Not trained. ${e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}.` : explainError(e)}`;
  } finally {
    training.value = false;
  }
}
async function revert() {
  if (training.value) return;
  training.value = true;
  trainNote.value = '';
  try {
    t.value = await api.revert();
    asking.value = false;
    trainNote.value = 'Back to the built-in list. Your labels are kept.';
    queue = [];
    await advance();
    watch();
  } catch (e) {
    trainNote.value = `Not changed. ${explainError(e)}`;
  } finally {
    training.value = false;
  }
}
</script>

<template>
  <AppPage title="Teach">
    <UiEmpty v-if="noModels" icon="paw-off" title="The animal models aren’t installed" body="Teach needs the models that spot animals and tell species apart. It’s a one-time download." data-test="teach-nomodels">
      <UiButton title="Detection models" data-test="teach-models" @click="router.push('/settings/models')" />
    </UiEmpty>
    <p v-if="error" class="err" role="alert" data-test="teach-error">{{ error }}</p>
    <template v-if="t && !noModels">
      <p class="lead">Tap what each animal is. Not sure? Tap <b>Deer, can’t tell</b> or <b>Skip</b>: a wrong label hurts more than a missing one.</p>
      <UiSection title="Labeled so far">
        <div v-for="b in BARS" :key="b.key" class="count" :data-test="`teach-count-${b.key}`">
          <span class="what">{{ b.label }}</span>
          <span class="bar" aria-hidden="true"><i :style="{ width: `${barWidth(t, b.key)}%` }" /></span>
          <b>{{ (t.counts[b.key] ?? 0).toLocaleString('en-US') }}</b>
        </div>
        <p class="pad hint" data-test="teach-advice">
          <b>{{ t.need }} of each to start, {{ t.good }}+ for good results.</b> {{ advice(t) }}<template v-if="others"> Also labeled: {{ others }}.</template>
        </p>
      </UiSection>

      <UiSection title="What is this?">
        <div v-if="cur" class="block">
          <img :key="cur.id" class="crop" :src="api.cropUrl(cur.id)" alt="Animal from your camera" data-test="teach-crop" />
          <p class="hint guess" data-test="teach-guess">
            <template v-if="cur.label">You labeled it: {{ nameOf(cur.label) }} · </template>Its guess: {{ nameOf(cur.guess) }}<template v-if="cur.sure !== null"> ({{ cur.sure }}%)</template><template v-if="cur.camera"> · {{ cur.camera }}</template><template v-if="cur.ts"> · {{ cur.ts.replace('T', ' ') }}</template>
          </p>
          <div class="grid">
            <UiButton v-for="k in BUTTONS" :key="k" :title="nameOf(k)" :kind="k === 'buck' || k === 'doe' ? 'primary' : k === 'skip' ? 'ghost' : 'secondary'" :loading="saving === k" :disabled="!!saving && saving !== k" :data-test="`teach-${k}`" @click="tap(k)" />
          </div>
          <div class="line">
            <select v-if="t.species.length" v-model="other" class="pick" aria-label="Another animal" :disabled="!!saving" data-test="teach-other" @change="tap(other)">
              <option value="">Another animal…</option>
              <option v-for="s in t.species" :key="s" :value="s">{{ nameOf(s) }}</option>
            </select>
            <span class="grow" />
            <UiButton title="Undo" kind="ghost" icon="undo" :disabled="!last.length || (!!saving && saving !== 'undo')" :loading="saving === 'undo'" data-test="teach-undo" @click="undo" />
          </div>
          <p v-if="note" class="bad" role="alert" data-test="teach-note">{{ note }}</p>
        </div>
        <div v-else class="block">
          <p class="say" data-test="teach-none">{{ t.prepared ? 'Nothing left to label right now. New photos add more.' : 'Nothing to label yet: animals show here once your photos have been checked.' }}<template v-if="t.toPrepare"> {{ t.toPrepare.toLocaleString('en-US') }} older photos are still being prepared.</template></p>
          <div v-if="last.length" class="line">
            <span class="grow" />
            <UiButton title="Undo" kind="ghost" icon="undo" :loading="saving === 'undo'" data-test="teach-undo" @click="undo" />
          </div>
        </div>
        <p v-if="t.off.length" class="pad hint">Not in the list (turned off in <a href="/next/settings/animals" @click.prevent="router.push('/settings/animals')">Animals</a>): {{ t.off.map(nameOf).join(', ') }}</p>
      </UiSection>

      <UiSection title="Train">
        <div class="block">
          <p class="say" data-test="teach-head">{{ headLine(t) }}</p>
          <p v-if="t.taught?.summary" class="hint">Last training: {{ t.taught.summary }}</p>
          <p v-if="t.relabeling" class="hint" role="status" data-test="teach-relabeling"><span class="spin" aria-hidden="true" /> Labeling your photos again…</p>
          <p v-else-if="t.relabeled" class="hint">Labeled again: {{ t.relabeled.changed.toLocaleString('en-US') }} animals changed, in {{ t.relabeled.photos.toLocaleString('en-US') }} photos.</p>
          <div v-if="asking" class="ask" data-test="teach-ask">
            <p>Go back to the built-in list? Your labels stay, so you can train again later.</p>
            <div class="btns">
              <UiButton title="Go back" kind="danger" :loading="training" data-test="teach-revert-yes" @click="revert" />
              <UiButton title="Cancel" kind="ghost" data-test="teach-revert-no" @click="asking = false" />
            </div>
          </div>
          <div v-else class="btns">
            <UiButton title="Train now" :disabled="!t.canTrain" :loading="training" data-test="teach-train" @click="train" />
            <UiButton v-if="t.taught" title="Undo training" kind="ghost" :disabled="training" data-test="teach-revert" @click="asking = true" />
          </div>
          <p v-if="!t.canTrain" class="hint">Train now works once two kinds have at least {{ t.min }} labels each.</p>
          <p v-if="trainNote" class="say after" role="status" data-test="teach-train-note">{{ trainNote }}</p>
        </div>
      </UiSection>
      <p class="foot">Training runs on this server in a few seconds; then every photo is labeled again and the forecast is counted again. Your labels never leave this server. Hunting decisions are yours: this only sorts photos.</p>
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
.count {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 15px;
}
.what {
  width: 56px;
  flex: none;
}
.bar {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: var(--ch-soft);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--ch-brand);
}
.count b {
  min-width: 34px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.pad {
  margin: 0;
  padding: 10px 14px;
}
.hint {
  font-size: 12px;
  color: var(--ch-sub);
}
.block {
  padding: 12px 14px;
}
.block .hint {
  margin: 8px 0 0;
}
.crop {
  display: block;
  width: 100%;
  max-height: 46vh;
  object-fit: contain;
  border-radius: 8px;
  background: var(--ch-soft);
  min-height: 120px;
}
.guess {
  margin-bottom: 12px !important;
}
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.line {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
.pick {
  min-width: 0;
  max-width: 60%;
  padding: 8px 10px;
  border: 1px solid var(--ch-line);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.grow {
  flex: 1;
}
.say {
  margin: 0;
  font-size: 14px;
}
.say.after {
  margin-top: 12px;
}
.bad {
  margin: 12px 0 0;
  font-size: 14px;
  color: var(--ch-danger);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.ask {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  font-size: 14px;
}
.ask p {
  margin: 0;
}
.foot {
  margin: 10px 20px 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.spin {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 4px;
  vertical-align: -1px;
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
