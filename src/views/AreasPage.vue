<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { confirmDialog } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { distanceM, formatArea, formatDistance, polygonAreaM2 } from '../lib/geo';
import { deleteShape, listShapes, type Shape } from '../lib/markups';
import { mapBus } from '../lib/mapBus';
import { settings } from '../lib/settings';

/** Areas and lines saved from the measure tool. */
const { toMap } = useNav();
const items = ref<Shape[]>([]);
async function load() {
  items.value = await listShapes();
}
onIonViewWillEnter(load);

function size(s: Shape) {
  if (s.type === 'polygon' && s.coords.length >= 3) return formatArea(polygonAreaM2(s.coords), settings.units);
  let m = 0;
  for (let i = 1; i < s.coords.length; i++) m += distanceM(s.coords[i - 1], s.coords[i]);
  return formatDistance(m, settings.units);
}
function show(s: Shape) {
  if (!s.coords.length) return;
  const xs = s.coords.map((c) => c[0]);
  const ys = s.coords.map((c) => c[1]);
  mapBus.flyTo({ bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  toMap();
}
async function remove(s: Shape) {
  if (!(await confirmDialog(s.type === 'polygon' ? 'Delete area?' : 'Delete line?', s.name, 'Delete', true))) return;
  await deleteShape(s.id);
  await load();
}
</script>

<template>
  <AppPage title="Areas & Lines">
    <UiEmpty
      v-if="!items.length"
      icon="vector-polygon"
      title="No saved areas yet"
      body="Use Measure on the map, then Save, to keep a hunt area or a route here."
    />
    <div v-for="s in items" :key="s.id" class="row" @click="show(s)">
      <span class="icon" :style="{ background: s.color }"><MdiIcon :name="s.type === 'polygon' ? 'vector-polygon' : 'vector-line'" :size="18" color="#fff" /></span>
      <div class="body">
        <div class="name">{{ s.name }}</div>
        <div class="muted">{{ s.type === 'polygon' ? 'Area' : 'Line' }} · {{ size(s) }} · {{ new Date(s.created).toLocaleDateString() }}</div>
      </div>
      <button class="go" :aria-label="`Delete ${s.name}`" @click.stop="remove(s)"><MdiIcon name="trash-can-outline" :size="22" color="var(--ch-danger)" /></button>
    </div>
  </AppPage>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--ch-card);
  padding: 12px 16px;
  border-bottom: 1px solid var(--ch-line);
}
.icon {
  width: 36px;
  height: 36px;
  border-radius: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.body {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 16px;
  font-weight: 600;
}
.go {
  background: none;
  border: 0;
  padding: 6px;
}
</style>
