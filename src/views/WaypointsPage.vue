<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { choose } from '../composables/dialogs';
import { deleteSpotWithUndo } from '../composables/deleteSpot';
import { shareSpot } from '../composables/shareSpot';
import { useNav } from '../composables/nav';
import { bearingDeg, degToCardinal, distanceM, formatDistance } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { iconFor, listWaypoints, spotListLine, spotMatches, WAYPOINT_ICONS, type Waypoint } from '../lib/markups';
import { lastKnownFix } from '../lib/platform/location';
import { settings } from '../lib/settings';
import { mapCenterNow } from '../lib/weatherPlace';
import { cachedProperties, forecastServer, getProperties, loadPairing, type ServerProperty } from '../lib/forecastServer';
import { camerasWithoutSpot, camerasWithPlace, linkedCameras, newSpotQuery } from '../lib/spotLink';

const { push, toMap } = useNav();
const items = ref<Waypoint[]>([]);
const filter = ref<string | null>(null);
const properties = ref<ServerProperty[] | null>(null);
/** Where distances are measured from: your last GPS fix (5 min or newer), else the map center. */
const from = ref<{ coord: [number, number]; you: boolean }>({ coord: mapCenterNow(mapBus, settings.lastCenter), you: false });
const query = ref('');
// a spot deleted (or put back with Undo) elsewhere, e.g. on its page just closed
watch(
  () => mapBus.markupsVersion,
  async () => (items.value = await listWaypoints()),
);
onIonViewWillEnter(async () => {
  items.value = await listWaypoints();
  const fix = await lastKnownFix(5 * 60e3);
  from.value = fix ? { coord: [fix.lon, fix.lat], you: true } : { coord: mapCenterNow(mapBus, settings.lastCenter), you: false };
  // admin access key only (only its camera list has locations): cameras on the forecast server with no spot yet
  if (!forecastServer.loaded) await loadPairing();
  if (forecastServer.pairing?.role !== 'admin') return void (properties.value = null);
  properties.value = await cachedProperties();
  getProperties().then((p) => (properties.value = p), () => {});
});
/** "Add a spot for this camera": cameras the server has a location for and no spot here is linked to. */
const unspotted = computed(() => {
  const p = forecastServer.pairing;
  if (!p || p.role !== 'admin') return [];
  return camerasWithoutSpot(camerasWithPlace(properties.value), linkedCameras(items.value, p), items.value);
});
const addForCamera = (c: (typeof unspotted.value)[number]) => push(`/spot/new?${new URLSearchParams(newSpotQuery(c))}`);

const used = computed(() => WAYPOINT_ICONS.filter((i) => items.value.some((w) => w.icon === i.id)));
const shown = computed(() => {
  const byType = filter.value ? items.value.filter((w) => w.icon === filter.value) : items.value;
  const q = query.value.trim().toLowerCase();
  // the search: name, notes and game (spotMatches), or the type's name
  return q ? byType.filter((w) => spotMatches(w, q) || iconFor(w.icon).label.toLowerCase().includes(q)) : byType;
});
const info = (w: Waypoint) => {
  const d = distanceM(from.value.coord, [w.lon, w.lat]);
  return spotListLine(w, `${formatDistance(d, settings.units)} ${degToCardinal(bearingDeg(from.value.coord, [w.lon, w.lat]))}`);
};
/**
 * The row's More menu: Share, Edit and Delete (Delete asks again, then offers Undo, like the map's spot card). Show on
 * map keeps its own button.
 */
async function rowMenu(w: Waypoint) {
  const pick = await choose<'share' | 'edit' | 'delete'>(w.name, [
    { text: 'Share', value: 'share' },
    { text: 'Edit', value: 'edit' },
    { text: 'Delete', value: 'delete', destructive: true },
  ]);
  if (pick === 'share') await shareSpot(w);
  else if (pick === 'edit') push(`/spot/${w.id}`);
  else if (pick === 'delete') await remove(w);
}
async function remove(w: Waypoint) {
  await deleteSpotWithUndo(w, {
    onGone: () => {
      items.value = items.value.filter((x) => x.id !== w.id);
      if (filter.value && !items.value.some((x) => x.icon === filter.value)) filter.value = null;
    },
  }); // Undo: the list reloads (watch above)
}
/** New spot at your last GPS fix, or the map center; the editor lets you change the coordinates. */
async function add() {
  const fix = await lastKnownFix(5 * 60e3);
  const [lon, lat] = fix ? [fix.lon, fix.lat] : mapCenterNow(mapBus, settings.lastCenter);
  push(`/spot/new?lon=${lon.toFixed(7)}&lat=${lat.toFixed(7)}`);
}
function show(w: Waypoint) {
  mapBus.flyTo({ center: [w.lon, w.lat], zoom: 16, spotId: w.id });
  toMap();
}
</script>

<template>
  <AppPage title="Spots">
    <div style="padding: 16px 16px 8px">
      <UiButton title="Add spot" icon="map-marker-plus-outline" @click="add" />
      <p class="muted" style="margin: 8px 0 0">Or press and hold the map where you want one.</p>
      <div v-if="items.length > 1" class="search">
        <MdiIcon name="magnify" :size="20" color="var(--ch-sub)" />
        <input v-model="query" class="q" type="search" placeholder="Search spots (name, notes, type)" aria-label="Search spots" data-test="spots-search" />
      </div>
      <p v-if="items.length" class="muted from" data-test="spots-from">Distances are from {{ from.you ? 'you' : 'the map center (no GPS fix yet)' }}.</p>
    </div>
    <div v-if="used.length > 1" class="chips" style="padding: 0 16px 8px">
      <UiChip label="All" :active="!filter" @click="filter = null" />
      <UiChip v-for="i in used" :key="i.id" :label="i.label" :active="filter === i.id" :color="i.color" @click="filter = i.id" />
    </div>
    <UiEmpty v-if="!shown.length && items.length" icon="magnify" title="No matching spots" body="Try other words, or clear the search." />
    <UiEmpty
      v-else-if="!shown.length"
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
      <button class="go" :aria-label="`Show ${w.name} on the map`" :data-test="`row-map-${w.id}`" @click.stop="show(w)">
        <MdiIcon name="map-marker-radius-outline" :size="24" color="var(--ch-brand-ink)" /><span class="go-t" aria-hidden="true">Map</span>
      </button>
      <button class="go" :aria-label="`More for ${w.name}: share, edit or delete`" :data-test="`row-menu-${w.id}`" @click.stop="rowMenu(w)">
        <MdiIcon name="dots-vertical" :size="24" color="var(--ch-sub)" /><span class="go-t" aria-hidden="true">More</span>
      </button>
    </div>
    <template v-if="unspotted.length">
      <h2 class="cams-head">Forecast cameras without a spot</h2>
      <div v-for="c in unspotted" :key="c.camera" class="row" :data-test="`add-for-${c.camera}`" @click="addForCamera(c)">
        <span class="icon" :style="{ background: iconFor('camera').color }"><MdiIcon name="cctv" :size="18" color="#fff" /></span>
        <div class="body">
          <div class="name">{{ c.name }}</div>
          <div class="muted">On your forecast server · Add a spot for this camera</div>
        </div>
        <MdiIcon name="map-marker-plus-outline" :size="22" color="var(--ch-brand-ink)" />
      </div>
    </template>
  </AppPage>
</template>

<style scoped>
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 0 12px;
  min-height: 48px;
  border-radius: 12px;
  border: 1px solid var(--ch-field);
  background: var(--ch-card);
}
.q {
  flex: 1;
  min-width: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 16px;
  color: var(--ch-ink);
  outline: none;
}
.from {
  margin: 8px 0 0;
}
.cams-head {
  margin: 18px 16px 6px;
  font-size: 13px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--ch-sub);
}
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
  color: var(--ch-sub);
}
.go-t {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}
</style>
