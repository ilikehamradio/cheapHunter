<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { choose, confirmDialog, promptDialog } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { distanceM, formatArea, formatDistance, polygonAreaM2 } from '../lib/geo';
import { deleteShape, listShapes, renameShape, shareShapeGpx, shortDate, type Shape } from '../lib/markups';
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
async function rename(s: Shape) {
  const name = await promptDialog(s.type === 'polygon' ? 'Rename area' : 'Rename line', { value: s.name, okText: 'Save' });
  if (!name?.trim() || name.trim() === s.name) return;
  await renameShape(s.id, name);
  await load();
}
/** The row's More menu, the same as on Tracks; Delete last (it asks again). */
async function rowMenu(s: Shape) {
  const pick = await choose<'show' | 'rename' | 'share' | 'delete'>(s.name, [
    { text: 'Show on map', value: 'show' },
    { text: 'Rename', value: 'rename' },
    { text: 'Share (GPX file)', value: 'share' },
    { text: 'Delete', value: 'delete', destructive: true },
  ]);
  if (pick === 'show') show(s);
  else if (pick === 'rename') await rename(s);
  else if (pick === 'share') await shareShapeGpx(s);
  else if (pick === 'delete') await remove(s);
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
        <div class="muted">{{ [s.type === 'polygon' ? 'Area' : 'Line', size(s), shortDate(s.created)].filter(Boolean).join(' · ') }}</div>
      </div>
      <button class="go" :aria-label="`More for ${s.name}: rename, share or delete`" :data-test="`area-menu-${s.id}`" @click.stop="rowMenu(s)">
        <MdiIcon name="dots-vertical" :size="24" color="var(--ch-sub)" /><span class="go-t" aria-hidden="true">More</span>
      </button>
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
  min-width: 48px;
  min-height: 48px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
}
.go-t {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  color: var(--ch-sub);
}
</style>
