<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { confirmDialog } from '../composables/dialogs';
import { shareSpot } from '../composables/shareSpot';
import { useNav } from '../composables/nav';
import { bearingDeg, degToCardinal, distanceM, formatDistance } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { deleteWaypoint, iconFor, listWaypoints, WAYPOINT_ICONS, type Waypoint } from '../lib/markups';
import { lastKnownFix } from '../lib/platform/location';
import { settings } from '../lib/settings';

const { push, toMap } = useNav();
const items = ref<Waypoint[]>([]);
const filter = ref<string | null>(null);
onIonViewWillEnter(async () => (items.value = await listWaypoints()));

const used = computed(() => WAYPOINT_ICONS.filter((i) => items.value.some((w) => w.icon === i.id)));
const shown = computed(() => (filter.value ? items.value.filter((w) => w.icon === filter.value) : items.value));
const info = (w: Waypoint) => {
  const d = distanceM(mapBus.center, [w.lon, w.lat]);
  return `${iconFor(w.icon).label} · ${formatDistance(d, settings.units)} ${degToCardinal(bearingDeg(mapBus.center, [w.lon, w.lat]))} · ${new Date(w.created).toLocaleDateString()}`;
};
async function remove(w: Waypoint) {
  if (!(await confirmDialog('Delete spot?', w.name, 'Delete', true))) return;
  await deleteWaypoint(w.id);
  items.value = items.value.filter((x) => x.id !== w.id);
  if (filter.value && !items.value.some((x) => x.icon === filter.value)) filter.value = null;
}
/** New spot at your last GPS fix, or the map center; the editor lets you change the coordinates. */
async function add() {
  const fix = await lastKnownFix(5 * 60e3);
  const [lon, lat] = fix ? [fix.lon, fix.lat] : mapBus.center;
  push(`/spot/new?lon=${lon.toFixed(7)}&lat=${lat.toFixed(7)}`);
}
function show(w: Waypoint) {
  mapBus.flyTo({ center: [w.lon, w.lat], zoom: 16 });
  toMap();
}
</script>

<template>
  <AppPage title="Spots">
    <div style="padding: 16px 16px 8px">
      <UiButton title="Add spot" icon="map-marker-plus-outline" @click="add" />
      <p class="muted" style="margin: 8px 0 0">Starts at your location (or the map center) and you can type in other coordinates. You can also long-press the map. Distances are from the map center.</p>
    </div>
    <div v-if="used.length > 1" class="chips" style="padding: 0 16px 8px">
      <UiChip label="All" :active="!filter" @click="filter = null" />
      <UiChip v-for="i in used" :key="i.id" :label="i.label" :active="filter === i.id" :color="i.color" @click="filter = i.id" />
    </div>
    <UiEmpty
      v-if="!shown.length"
      icon="map-marker-plus-outline"
      title="No spots yet"
      body="Mark stands, cameras, scrapes, rubs, bedding, sign and harvests."
    />
    <div v-for="w in shown" :key="w.id" class="row" @click="push(`/spot/${w.id}`)">
      <span class="icon" :style="{ background: w.color || iconFor(w.icon).color }"><MdiIcon :name="iconFor(w.icon).icon" :size="18" color="#fff" /></span>
      <div class="body">
        <div class="name">{{ w.name }}</div>
        <div class="muted">{{ info(w) }}<template v-if="w.photos.length"> · {{ w.photos.length === 1 ? "1 photo" : `${w.photos.length} photos` }}</template></div>
      </div>
      <button class="go" :aria-label="`Share ${w.name}`" @click.stop="shareSpot(w)"><MdiIcon name="share-variant-outline" :size="22" color="var(--ch-brand)" /></button>
      <button class="go" aria-label="Show on map" @click.stop="show(w)"><MdiIcon name="map-marker-radius-outline" :size="24" color="var(--ch-brand)" /></button>
      <button class="go" :aria-label="`Delete ${w.name}`" @click.stop="remove(w)"><MdiIcon name="trash-can-outline" :size="22" color="var(--ch-danger)" /></button>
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
