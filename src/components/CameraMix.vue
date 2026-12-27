<script setup lang="ts">
// "Pick cameras…" under the forecast's Cameras picker: check any mix of cameras and properties, then Show. A property's
// box checks all its cameras. The same choice as the server's older web page ("Custom…").
import { computed, ref } from 'vue';
import { cameraLabels } from '../lib/serverUpload';
import { camerasOf, mixPick, type CamPickCamera, type CamPickProperty } from '../lib/cameraPick';
import type { Selection } from '../lib/forecastServer';
import UiButton from './ui/UiButton.vue';

const props = defineProps<{ cameras: CamPickCamera[]; properties: CamPickProperty[]; selection: Selection | undefined }>();
const emit = defineEmits<{ pick: [p: NonNullable<ReturnType<typeof mixPick>>]; cancel: [] }>();

// from "everything" it starts empty: checking the few wanted beats unchecking all the others
const on = ref(new Set(props.selection ? camerasOf(props.cameras, props.selection) : []));
const problem = ref('');
const labels = computed(() => cameraLabels(props.cameras));
const groups = computed(() => {
  const at = props.properties.map((p) => ({ id: p.property_id as number | null, name: p.name, cams: props.cameras.filter((c) => c.property_id === p.property_id) })).filter((g) => g.cams.length);
  const loose = props.cameras.filter((c) => !at.some((g) => g.id === c.property_id));
  return loose.length ? [...at, { id: null, name: 'Other cameras', cams: loose }] : at;
});
const count = (cams: CamPickCamera[]) => cams.filter((c) => on.value.has(c.camera)).length;
function set(ids: string[], checked: boolean) {
  problem.value = '';
  const next = new Set(on.value);
  for (const id of ids) checked ? next.add(id) : next.delete(id);
  on.value = next;
}
function show() {
  const p = mixPick(props.cameras, props.properties, [...on.value]);
  if (!p) return void (problem.value = 'Check at least one camera.');
  emit('pick', p);
}
const box = (e: Event) => (e.target as HTMLInputElement).checked;
</script>

<template>
  <form class="mix" data-test="camera-mix" aria-label="Pick cameras" @submit.prevent="show" @keydown.esc="emit('cancel')">
    <div v-for="g in groups" :key="g.id ?? '-'" class="grp">
      <label v-if="groups.length > 1" class="ck whole">
        <input type="checkbox" :checked="count(g.cams) === g.cams.length" :indeterminate.prop="count(g.cams) > 0 && count(g.cams) < g.cams.length" :data-test="`mix-p-${g.id ?? 'other'}`" @change="set(g.cams.map((c) => c.camera), box($event))" />
        <span>{{ g.name }}</span>
      </label>
      <div class="cams" :class="{ in: groups.length > 1 }">
        <label v-for="c in g.cams" :key="c.camera" class="ck">
          <input type="checkbox" :checked="on.has(c.camera)" :data-test="`mix-c-${c.camera}`" @change="set([c.camera], box($event))" />
          <span>{{ labels.get(c.camera) ?? c.name }}</span>
        </label>
      </div>
    </div>
    <p v-if="problem" class="problem" role="alert" data-test="mix-problem">{{ problem }}</p>
    <div class="acts">
      <UiButton title="Show" data-test="mix-show" />
      <UiButton title="Cancel" kind="ghost" type="button" data-test="mix-cancel" @click="emit('cancel')" />
    </div>
  </form>
</template>

<style scoped>
.mix {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card);
}
.ck {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  font-size: 15px;
  overflow-wrap: anywhere;
}
.ck input {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0;
}
.whole {
  font-weight: 650;
}
.cams {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 12px;
}
.cams.in {
  margin: 10px 0 0 28px;
}
.problem {
  margin: 0;
  color: var(--ch-danger);
}
.acts {
  display: flex;
  gap: 8px;
}
</style>
