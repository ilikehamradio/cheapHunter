<script setup lang="ts">
/**
 * Delete copies, for one camera: the files that are exact copies of photos already counted. First the list (what goes,
 * what stays and why), then one clear question with a red Delete, then the delete a few files at a time so the panel
 * can say how far it is. Each file is compared byte for byte by the server right before it goes. In the page, under
 * the camera's row: nothing covers the screen.
 */
import { onMounted, ref } from 'vue';
import UiButton from '../../components/ui/UiButton.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { AT_ONCE, plural, type Copies, type Deleted, createCamToolsClient } from '../camtools';

const props = defineProps<{ camera: string; name: string; api: ReturnType<typeof createCamToolsClient> }>();
const emit = defineEmits<{ close: [changed: boolean] }>();

type Step = 'load' | 'list' | 'ask' | 'going' | 'done';
const step = ref<Step>('load');
const data = ref<Copies | null>(null);
const error = ref('');
const accepted = ref(false);
const big = ref(0);
const at = ref(0);
const result = ref<Deleted>({ gone: 0, skipped: [], problem: '' });
const why = (e: unknown) => (e instanceof HttpError && e.detail ? e.detail : explainError(e));

async function load() {
  step.value = 'load';
  error.value = '';
  try {
    data.value = await props.api.copies(props.camera);
    step.value = 'list';
  } catch (e) {
    error.value = why(e);
  }
}
onMounted(load);

async function go() {
  const d = data.value;
  if (!d || step.value === 'going' || (d.warning && !accepted.value)) return;
  const ids = d.items.map((x) => x.id);
  const out: Deleted = { gone: 0, skipped: [], problem: '' };
  step.value = 'going';
  for (let i = 0; i < ids.length && !out.problem; i += AT_ONCE) {
    at.value = i;
    try {
      const r = await props.api.deleteCopies(ids.slice(i, i + AT_ONCE), d.warning);
      out.gone += r.gone;
      out.skipped.push(...r.skipped);
      out.problem = r.problem;
    } catch (e) {
      out.problem = why(e);
    }
  }
  result.value = out;
  step.value = 'done';
}
</script>

<template>
  <section class="copies" role="region" :aria-label="`Copies from ${name}`" data-test="copies">
    <h3>{{ step === 'ask' && data ? `Delete ${plural(data.items.length, 'copy', 'copies')} from your photo storage?` : step === 'done' ? (result.gone ? `${plural(result.gone, 'copy', 'copies')} deleted` : 'Nothing was deleted') : `Copies from ${name}` }}</h3>

    <template v-if="step === 'load'">
      <p v-if="error" class="bad" role="alert" data-test="copies-error">{{ error }}</p>
      <p v-else role="status">Looking for copies…</p>
      <div class="btns"><UiButton v-if="error" title="Try again" kind="secondary" @click="load" /><UiButton title="Close" kind="ghost" @click="emit('close', false)" /></div>
    </template>

    <template v-else-if="step === 'list' && data">
      <template v-if="big">
        <img class="whole" :src="api.photoUrl(big)" alt="The photo that stays" />
        <div class="btns"><UiButton title="Back to the list" kind="secondary" data-test="copies-back" @click="big = 0" /></div>
      </template>
      <template v-else>
        <p v-for="w in data.waiting" :key="w" class="bad">{{ w }}</p>
        <template v-if="data.items.length">
          <p class="hint">Each file is the same photo as one that stays, byte for byte. It’s compared once more right before it goes.</p>
          <div class="grid">
            <div v-for="x in data.items" :key="x.id" class="card" data-test="copies-item">
              <img :src="api.thumbUrl(x.keptId)" alt="" loading="lazy" />
              <div class="cap">
                <span v-if="x.when" class="when">{{ x.when }}</span>
                <span>Delete <b>{{ x.name }}</b></span>
                <span>Keep <b>{{ x.keptName }}</b></span>
              </div>
              <UiButton title="Whole photo" kind="secondary" @click="big = x.keptId" />
            </div>
          </div>
        </template>
        <p v-if="data.more" class="hint">{{ plural(data.more, 'more copy', 'more copies') }} after these.</p>
        <template v-for="r in data.readOnly" :key="r.message">
          <p>{{ r.message }}</p>
          <ul class="files"><li v-for="f in r.files" :key="f">{{ f }}</li></ul>
        </template>
        <template v-if="data.stays.length">
          <p><b>These stay</b></p>
          <ul class="files" data-test="copies-stays"><li v-for="s in data.stays" :key="s.path">{{ s.path }}<small>{{ s.reason }}</small></li></ul>
        </template>
        <p v-if="!data.total" class="hint" data-test="copies-none">No copies here any more.</p>
        <div class="btns">
          <UiButton v-if="data.items.length" :title="`Delete ${plural(data.items.length, 'copy', 'copies')}…`" kind="danger" data-test="copies-go" @click="step = 'ask'" />
          <UiButton title="Close" kind="ghost" data-test="copies-close" @click="emit('close', false)" />
        </div>
      </template>
    </template>

    <template v-else-if="step === 'ask' && data">
      <p>The other copy of each photo stays. Deleting is final: there’s no undo. Software can fail, so keep your own backup.</p>
      <div v-if="data.warning" class="warnbox" data-test="copies-warning">
        <p><b>{{ data.warning.title }}</b></p>
        <ul><li v-for="p in data.warning.points" :key="p">{{ p }}</li></ul>
        <label class="ck"><input v-model="accepted" type="checkbox" data-test="copies-accept" /> <span>{{ data.warning.accept }}</span></label>
      </div>
      <div class="btns">
        <UiButton :title="`Delete ${plural(data.items.length, 'copy', 'copies')}`" kind="danger" :disabled="!!data.warning && !accepted" data-test="copies-yes" @click="go" />
        <UiButton title="Cancel" kind="ghost" data-test="copies-cancel" @click="step = 'list'" />
      </div>
    </template>

    <p v-else-if="step === 'going' && data" role="status" aria-live="polite" data-test="copies-going">{{ at }} of {{ data.items.length }} checked…</p>

    <template v-else-if="step === 'done'">
      <p v-if="result.problem" class="bad" role="alert" data-test="copies-problem">{{ result.problem }}</p>
      <template v-if="result.skipped.length">
        <p>These stay:</p>
        <ul class="files" data-test="copies-skipped"><li v-for="s in result.skipped" :key="s.name + s.reason">{{ s.name }}<small>{{ s.reason }}</small></li></ul>
      </template>
      <div class="btns"><UiButton title="Done" data-test="copies-done" @click="emit('close', true)" /></div>
    </template>
  </section>
</template>

<style scoped>
.copies {
  padding: 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 14px;
}
h3 {
  margin: 0 0 10px;
  font-size: 16px;
}
p {
  margin: 0 0 10px;
}
.hint {
  font-size: 12px;
  color: var(--ch-sub);
}
.bad {
  color: var(--ch-danger);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
  margin-bottom: 10px;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  background: var(--ch-card);
}
.card img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 6px;
  background: var(--ch-control);
}
.cap {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.when {
  color: var(--ch-sub);
}
.whole {
  display: block;
  max-width: 100%;
  margin-bottom: 10px;
  border-radius: 8px;
}
.files {
  margin: 0 0 10px;
  padding-left: 18px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.files small {
  display: block;
  color: var(--ch-sub);
}
.warnbox {
  margin-bottom: 4px;
  padding: 12px;
  border: 1px solid var(--ch-danger);
  border-radius: 10px;
  font-size: 13px;
}
.warnbox ul {
  margin: 0 0 10px;
  padding-left: 18px;
}
.ck {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.ck input {
  flex: none;
  margin-top: 3px;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
</style>
