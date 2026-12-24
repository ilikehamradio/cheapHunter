<script setup lang="ts">
import { computed, ref } from 'vue';
import { showAlert } from '../composables/dialogs';
import { BASEMAPS, estimateTiles, type BasemapId } from '../lib/basemaps';
import { bboxArea } from '../lib/geo';
import { offlineEstimateText } from '../lib/mapOffline';
import { mapBus } from '../lib/mapBus';
import { downloads } from '../lib/regions';
import { settings } from '../lib/settings';
import UiButton from './ui/UiButton.vue';
import UiChip from './ui/UiChip.vue';

const emit = defineEmits<{ done: [] }>();
const ZOOMS = [
  { z: 14, label: 'Standard' },
  { z: 15, label: 'Detailed' },
  { z: 16, label: 'Max detail' },
];
const name = ref('');
const maxZoom = ref(15);
const maps = ref<BasemapId[]>([settings.basemap]);

const est = computed(() => (mapBus.bounds ? estimateTiles(mapBus.bounds, maxZoom.value, maps.value) : { tiles: 0, mb: 0 }));
const km2 = computed(() => (mapBus.bounds ? bboxArea(mapBus.bounds) : 0));
/** "About 270 acres · about 0.4 MB, plus land data", in the units chosen on the More page (no tile counts). */
const estimateText = computed(() => offlineEstimateText(km2.value, est.value.mb, settings.units));
const tooBig = computed(() => est.value.tiles > 120000);
const toggle = (id: BasemapId) => (maps.value = maps.value.includes(id) ? maps.value.filter((x) => x !== id) : [...maps.value, id]);

async function go() {
  if (!mapBus.bounds) return;
  if (mapBus.zoom < 8) {
    await showAlert('Zoom in more', 'Pick a smaller area — roughly a county or less works best.');
    return;
  }
  await downloads.start({
    name: name.value.trim() || `Area ${new Date().toLocaleDateString()}`,
    bbox: mapBus.bounds,
    maxZoom: maxZoom.value,
    basemaps: [...maps.value],
    enabledSources: { ...settings.enabledSources },
  });
  emit('done');
}
</script>

<template>
  <div class="panel" data-toast-anchor>
    <div class="title">Download this area for offline</div>
    <div class="muted">Everything inside the frame: property lines, parcel IDs, public land, and map imagery.</div>
    <input v-model="name" class="ch-input" style="margin-top: 10px" placeholder="Name (e.g. Deer Camp)" />
    <div class="label">Map detail</div>
    <div class="chips">
      <UiChip v-for="zz in ZOOMS" :key="zz.z" :label="zz.label" :active="maxZoom === zz.z" @click="maxZoom = zz.z" />
    </div>
    <div class="label">Basemaps</div>
    <div class="chips">
      <UiChip v-for="b in BASEMAPS" :key="b.id" :label="b.name" :active="maps.includes(b.id)" @click="toggle(b.id)" />
    </div>
    <div class="muted" style="margin-top: 10px" data-test="offline-estimate">{{ estimateText }}</div>
    <div v-if="tooBig" style="color: var(--ch-danger); margin-top: 4px">Too large — zoom in or lower the detail.</div>
    <div class="actions">
      <UiButton title="Cancel" kind="secondary" style="flex: 1" @click="emit('done')" />
      <UiButton title="Download" icon="download" style="flex: 1.4" :disabled="tooBig || maps.length === 0" @click="go" />
    </div>
  </div>
</template>

<style scoped>
.panel {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--ch-bg);
  border-radius: 18px 18px 0 0;
  padding: 16px 16px calc(20px + env(safe-area-inset-bottom, 0px));
  box-shadow: 0 -4px 14px rgba(0, 0, 0, 0.25);
  z-index: 5;
}
.title {
  font-size: 18px;
  font-weight: 700;
  margin-bottom: 4px;
}
.label {
  font-size: 12px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
  margin: 12px 0 6px;
}
.actions {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}
</style>
