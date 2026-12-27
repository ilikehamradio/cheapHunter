<script setup lang="ts">
import { Capacitor } from '@capacitor/core';
import { onIonViewWillEnter } from '@ionic/vue';
import { ref, watch } from 'vue';
import GpsMeter from '../components/GpsMeter.vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { choose, confirmDialog, promptDialog, showAlert } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { stopTrackAsked } from '../composables/trackStop';
import { getDb } from '../lib/db';
import { formatDistance } from '../lib/geo';
import { shareTrackGpx } from '../lib/markups';
import { mapBus } from '../lib/mapBus';
import { settings } from '../lib/settings';
import { listTracks, trackCoords, tracking, type TrackRow } from '../lib/tracking';

const { toMap } = useNav();
const native = Capacitor.isNativePlatform();
const items = ref<TrackRow[]>([]);
const now = ref(Date.now());
async function load() {
  items.value = await listTracks();
  now.value = Date.now();
}
onIonViewWillEnter(load);
watch(() => tracking.version, load);

function duration(ms: number) {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
async function setVisible(t: TrackRow, v: boolean) {
  const db = await getDb();
  await db.run('UPDATE tracks SET visible = ? WHERE id = ?', v ? 1 : 0, t.id);
  await load();
}
async function show(t: TrackRow) {
  const pts = await trackCoords(t.id);
  if (!pts.length) return;
  const xs = pts.map((p) => p.lon);
  const ys = pts.map((p) => p.lat);
  mapBus.flyTo({ bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  toMap();
}
async function rename(t: TrackRow) {
  const name = await promptDialog('Rename track', { value: t.name, okText: 'Save' });
  if (!name?.trim() || name.trim() === t.name) return;
  const db = await getDb();
  await db.run('UPDATE tracks SET name = ? WHERE id = ?', name.trim().slice(0, 80), t.id);
  await load();
}
/** Point the way back to where the track started (the same line and distance banner as going to a spot). */
async function navigateToStart(t: TrackRow) {
  const pts = await trackCoords(t.id);
  if (!pts.length) return;
  mapBus.setNavTarget({ id: `track:${t.id}`, name: `Start of ${t.name}`, coord: [pts[0].lon, pts[0].lat], mode: 'walk' });
  toMap();
}
/** The row's More menu: everything you can do with a track, Delete last (it asks again). */
async function rowMenu(t: TrackRow) {
  const pick = await choose<'show' | 'rename' | 'nav' | 'share' | 'delete'>(t.name, [
    { text: 'Show on map', value: 'show' },
    { text: 'Rename', value: 'rename' },
    { text: 'Navigate back to its start', value: 'nav' },
    { text: 'Share (GPX file)', value: 'share' },
    { text: 'Delete', value: 'delete', destructive: true },
  ]);
  if (pick === 'show') await show(t);
  else if (pick === 'rename') await rename(t);
  else if (pick === 'nav') await navigateToStart(t);
  else if (pick === 'share') await shareTrackGpx(t);
  else if (pick === 'delete') await remove(t);
}
async function remove(t: TrackRow) {
  if (!(await confirmDialog('Delete track?', t.name, 'Delete', true))) return;
  const db = await getDb();
  await db.batch([
    ['DELETE FROM track_points WHERE track_id = ?', [t.id]],
    ['DELETE FROM tracks WHERE id = ?', [t.id]],
  ]);
  await load();
}
async function toggleRecord() {
  try {
    if (tracking.activeId) await stopTrackAsked();
    else await tracking.start();
    await load();
  } catch (e: any) {
    await showAlert('Track recording', e?.message ?? String(e));
  }
}
</script>

<template>
  <AppPage title="Tracks">
    <div style="padding: 16px">
      <UiButton
        :title="tracking.activeId ? 'Stop recording' : 'Start recording'"
        :icon="tracking.activeId ? 'stop-circle' : 'record-circle-outline'"
        :kind="tracking.activeId ? 'danger' : 'primary'"
        @click="toggleRecord"
      />
      <GpsMeter v-if="tracking.activeId" class="track-gps" />
      <div class="muted" style="margin-top: 8px">{{ native ? 'Tracks record in the background with the screen off and need no signal.' : 'Keep the screen on and this page open while you record: a browser stops when the screen goes off. No signal needed.' }}</div>
    </div>
    <UiEmpty
      v-if="!items.length"
      icon="map-marker-path"
      title="No tracks yet"
      body="Record your walk in so you can find your way back to the truck — or to a blood trail."
    />
    <div v-for="t in items" :key="t.id" class="row" @click="show(t)">
      <span class="swatch" :style="{ background: t.color }" />
      <div class="body">
        <div class="name">{{ t.name }}{{ tracking.activeId === t.id ? '  ● REC' : '' }}</div>
        <div class="muted">{{ formatDistance(t.distance, settings.units) }} · {{ duration((t.ended ?? now) - t.started) }}</div>
      </div>
      <div class="onmap" @click.stop>
        <UiSwitch :model-value="!!t.visible" :label="`Show ${t.name} on the map`" @update:model-value="setVisible(t, $event)" />
        <span class="onmap-t" aria-hidden="true">On map</span>
      </div>
      <button class="more" :aria-label="`More for ${t.name}: rename, navigate, share or delete`" :data-test="`track-menu-${t.id}`" @click.stop="rowMenu(t)">
        <MdiIcon name="dots-vertical" :size="24" color="var(--ch-sub)" /><span class="more-t" aria-hidden="true">More</span>
      </button>
    </div>
  </AppPage>
</template>

<style scoped>
.track-gps {
  margin-top: 10px;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--ch-card);
  padding: 12px 16px;
  border-bottom: 1px solid var(--ch-line);
}
.swatch {
  width: 6px;
  height: 36px;
  border-radius: 3px;
}
.body {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 15px;
  font-weight: 600;
}
.onmap {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 48px;
}
.onmap-t,
.more-t {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  color: var(--ch-sub);
}
.onmap-t {
  margin-top: -4px;
}
.more {
  background: none;
  border: 0;
  min-width: 48px;
  min-height: 48px;
  margin-left: -4px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
}
</style>
