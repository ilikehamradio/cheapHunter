<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { confirmDialog } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { storageStats } from '../lib/db';
import { mapBus } from '../lib/mapBus';
import { downloads, type Region } from '../lib/regions';
import { settings } from '../lib/settings';

const { toMap } = useNav();
const stats = ref({ n: 0, parcels: 0, pub: 0 });
const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
onIonViewWillEnter(async () => {
  await downloads.refresh();
  stats.value = await storageStats();
});

function addArea() {
  mapBus.setMode('selectArea');
  toMap();
}
function show(r: Region) {
  mapBus.flyTo({ bbox: r.bbox });
  toMap();
}
async function confirmDelete(r: Region) {
  if (await confirmDialog('Delete offline area?', `"${r.name}" map tiles and land data will be removed (areas shared with other downloads are kept).`, 'Delete', true)) {
    await downloads.remove(r.id);
  }
}
const pct = (r: Region) => Math.round((downloads.live[r.id] ? downloads.live[r.id].progress : r.progress) * 100);
const statusText = (r: Region) =>
  r.status === 'complete'
    ? `${r.featureCount.toLocaleString()} land records · ${r.tileCount.toLocaleString()} tiles · ${(r.bytes / 1048576).toFixed(r.bytes < 10485760 ? 1 : 0)} MB`
    : r.status === 'error'
      ? `Failed: ${r.error}`
      : r.status === 'cancelled'
        ? 'Paused'
        : 'Waiting…';
</script>

<template>
  <AppPage title="Offline maps">
    <div class="intro">
      <p class="muted" style="margin: 0">
        Downloaded areas work with no cell signal: map imagery, property lines, parcel IDs and public land.<br />
        Saved on this phone: {{ plural(stats.parcels ?? 0, 'tax parcel') }} · {{ plural(stats.pub ?? 0, 'public land area') }}
      </p>
      <UiButton title="Download a new area" icon="map-marker-radius-outline" @click="addArea" />
    </div>
    <UiEmpty
      v-if="downloads.regions.length === 0"
      icon="cloud-download-outline"
      title="No offline areas yet"
      body="Pan the map to your hunting spot, tap “Download a new area”, then frame the area you want."
    />
    <div v-for="r in downloads.regions" :key="r.id" class="card">
      <button class="info" @click="show(r)">
        <div class="name">{{ r.name }}</div>
        <template v-if="downloads.live[r.id]">
          <div class="muted">{{ downloads.live[r.id].phase }} · {{ pct(r) }}%</div>
          <div class="muted">{{ downloads.live[r.id].detail }}</div>
          <div class="bar"><div class="fill" :style="{ width: `${pct(r)}%` }" /></div>
        </template>
        <div v-else class="muted" :style="r.status === 'error' ? { color: 'var(--ch-danger)' } : undefined">{{ statusText(r) }}</div>
        <div class="muted small">{{ r.basemaps.join(', ') }} · detail z{{ r.maxZoom }} · {{ new Date(r.created).toLocaleDateString() }}</div>
      </button>
      <div class="btns">
        <button v-if="downloads.live[r.id]" aria-label="Pause" @click="downloads.cancel(r.id)"><MdiIcon name="pause-circle-outline" :size="26" color="var(--ch-sub)" /></button>
        <button v-else-if="r.status !== 'complete'" aria-label="Resume" @click="downloads.resume(r.id, { ...settings.enabledSources })">
          <MdiIcon name="play-circle-outline" :size="26" color="var(--ch-brand-ink)" />
        </button>
        <button v-else aria-label="Refresh" @click="downloads.resume(r.id, { ...settings.enabledSources }, true)"><MdiIcon name="refresh" :size="24" color="var(--ch-sub)" /></button>
        <button aria-label="Delete" @click="confirmDelete(r)"><MdiIcon name="trash-can-outline" :size="24" color="var(--ch-danger)" /></button>
      </div>
    </div>
  </AppPage>
</template>

<style scoped>
.intro {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.card {
  display: flex;
  gap: 12px;
  background: var(--ch-card);
  margin: 10px 16px 0;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--ch-line);
}
.info {
  flex: 1;
  min-width: 0;
  background: none;
  border: 0;
  padding: 0;
  text-align: left;
  font-family: inherit;
  color: var(--ch-ink);
}
.name {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 3px;
}
.small {
  font-size: 11px;
  margin-top: 2px;
}
.bar {
  height: 6px;
  background: var(--ch-soft-2);
  border-radius: 3px;
  margin-top: 8px;
  overflow: hidden;
}
.fill {
  height: 6px;
  background: var(--ch-brand);
}
.btns {
  display: flex;
  flex-direction: column;
  gap: 14px;
  align-items: center;
}
.btns button {
  background: none;
  border: 0;
  padding: 0;
}
</style>
