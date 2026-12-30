<script setup lang="ts">
/** "Same spot as" for one camera, right on "Cameras and accuracy": read when it's opened, saved with its own Save. */
import { computed, onMounted, ref } from 'vue';
import { adminRequest, explainError } from '../lib/forecastServer';
import { getJson, putJson } from '../lib/platform/http';
import { normalizeViews, viewBody, viewOf, type ViewChoice, type Views } from '../lib/sameSpot';
import SameSpot from './SameSpot.vue';
import UiButton from './ui/UiButton.vue';

const props = defineProps<{ camera: string; others: { id: string; name: string; sub: string }[] }>();
const emit = defineEmits<{ saved: []; cancel: [] }>();
const views = ref<Views | null>(null);
const view = ref<ViewChoice>('auto');
const mates = ref<string[]>([]);
const error = ref('');
const problem = ref('');
const saving = ref(false);
const now = () => ({ view: view.value, mates: mates.value });
const known = computed(() => [props.camera, ...props.others.map((o) => o.id)]);

async function load() {
  error.value = '';
  try {
    const { url, headers } = await adminRequest('/camera-views');
    views.value = normalizeViews(await getJson(url, { headers, timeoutMs: 30000 }));
    ({ view: view.value, mates: mates.value } = viewOf(views.value, props.camera));
  } catch (e) {
    error.value = explainError(e);
  }
}
onMounted(load);
/** Something was changed here, even if it can't be saved yet (These cameras, with none checked). */
const dirty = () => {
  if (!views.value) return false;
  const r = viewBody(views.value, props.camera, now(), known.value);
  return 'problem' in r || !!r.body;
};
defineExpose({ dirty });
const together = computed(() => {
  const m = views.value?.cameras[props.camera]?.mates.map((id) => props.others.find((o) => o.id === id)?.name ?? id) ?? [];
  return m.length ? `Counted together now with ${m.join(', ')}.` : 'Counted on its own now.';
});
async function save() {
  if (saving.value) return;
  const r = viewBody(views.value, props.camera, now(), known.value);
  problem.value = 'problem' in r ? r.problem : '';
  if ('problem' in r) return;
  if (!r.body) return emit('cancel');
  saving.value = true;
  try {
    const { url, headers } = await adminRequest(`/cameras/${encodeURIComponent(props.camera)}/view`);
    views.value = normalizeViews(await putJson(url, r.body, { headers, timeoutMs: 60000 }));
    emit('saved');
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="sf" data-test="spot-form" @submit.prevent="save">
    <template v-if="error">
      <p class="err" role="alert">{{ error }}</p>
      <div class="acts"><UiButton title="Try again" icon="refresh" type="button" data-test="spot-retry" @click="load" /><UiButton title="Cancel" kind="secondary" type="button" @click="emit('cancel')" /></div>
    </template>
    <p v-else-if="!views" class="now" role="status">Loading…</p>
    <template v-else>
      <p class="now" data-test="spot-now">{{ together }}</p>
      <SameSpot v-model:view="view" v-model:mates="mates" :name="`check-${camera}`" :others="others" />
      <p v-if="problem" class="err" role="alert" data-test="spot-problem">{{ problem }}</p>
      <div class="acts"><UiButton title="Save" :loading="saving" type="submit" data-test="spot-save" /><UiButton title="Cancel" kind="secondary" type="button" data-test="spot-cancel" @click="emit('cancel')" /></div>
    </template>
  </form>
</template>

<style scoped>
.sf {
  padding: 12px 0 0;
}
.now {
  margin: 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.err {
  margin: 10px 0 0;
  color: var(--ch-danger);
  font-size: 14px;
  font-weight: 600;
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
</style>
