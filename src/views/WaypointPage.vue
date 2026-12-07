<script setup lang="ts">
import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert } from '../composables/dialogs';
import { openInMapApp } from '../composables/mapApp';
import { useNav } from '../composables/nav';
import { bearingDeg, degToCardinal, distanceM, formatCoord, formatDistance, formatYards } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { deleteWaypoint, draftWaypoint, getWaypoint, insertWaypoint, updateWaypoint, WAYPOINT_ICONS, type Waypoint } from '../lib/markups';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { copyIn, deleteFile, displayUrl } from '../lib/platform/files';
import { lastKnownFix } from '../lib/platform/location';
import { settings } from '../lib/settings';

const route = useRoute();
const { back, toMap } = useNav();
/** /waypoint/new?lon=&lat=[&name=]: a new waypoint that's only saved when you tap Save. */
const isNew = computed(() => route.params.id === 'new');
let saved = false;
const w = ref<Waypoint | null>(null);
const here = ref<[number, number] | null>(null);
const travel = ref<TravelMode>('walk');
const photoUrl = ref('');
const nameEl = ref<HTMLInputElement | null>(null);

watch(
  () => route.params.id as string | undefined,
  async (id) => {
    if (!id) return;
    if (id === 'new') {
      const lon = Number(route.query.lon);
      const lat = Number(route.query.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return back();
      w.value = draftWaypoint(lon, lat, 'pin', typeof route.query.name === 'string' ? route.query.name : undefined);
    } else {
      w.value = await getWaypoint(id);
    }
    if (isNew.value) setTimeout(() => nameEl.value?.select(), 350);
    const fix = await lastKnownFix(30 * 60e3);
    if (fix) here.value = [fix.lon, fix.lat];
  },
  { immediate: true },
);
watch(
  () => w.value?.photo,
  async (p) => (photoUrl.value = p ? await displayUrl(p, 'image/jpeg') : ''),
);

const modes = Object.keys(TRAVEL_MODES) as TravelMode[];
const dist = computed(() => (here.value && w.value ? distanceM(here.value, [w.value.lon, w.value.lat]) : null));
const fromYou = computed(() => {
  if (dist.value === null || !here.value || !w.value) return null;
  const b = bearingDeg(here.value, [w.value.lon, w.value.lat]);
  return `${formatDistance(dist.value, settings.units)} (${formatYards(dist.value)}) ${degToCardinal(b)} · ${b.toFixed(0)}°`;
});

// ---------- coordinates: editable latitude / longitude (decimal degrees) ----------
const latText = ref('');
const lonText = ref('');
watch(
  () => w.value?.id,
  () => {
    if (!w.value) return;
    latText.value = w.value.lat.toFixed(6);
    lonText.value = w.value.lon.toFixed(6);
  },
  { immediate: true },
);
const parseDeg = (t: string) => {
  const v = Number(t.trim().replace(/[°\s]/g, ''));
  return t.trim() !== '' && Number.isFinite(v) ? v : null;
};
const latErr = computed(() => {
  const v = parseDeg(latText.value);
  return v === null ? 'Enter a number, e.g. 35.93055' : Math.abs(v) > 90 ? 'Latitude is between -90 and 90' : '';
});
const lonErr = computed(() => {
  const v = parseDeg(lonText.value);
  return v === null ? 'Enter a number, e.g. -85.37253' : Math.abs(v) > 180 ? 'Longitude is between -180 and 180' : '';
});
const coordsOk = computed(() => !latErr.value && !lonErr.value);
function onCoordInput(which: 'lat' | 'lon', e: Event) {
  const t = (e.target as HTMLInputElement).value;
  // pasted "lat, lon" into either box: fill both
  const pair = t.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (pair) {
    latText.value = pair[1];
    lonText.value = pair[2];
  } else if (which === 'lat') latText.value = t;
  else lonText.value = t;
  if (coordsOk.value && w.value) w.value = { ...w.value, lat: parseDeg(latText.value)!, lon: parseDeg(lonText.value)! };
}

function pickType(id: string) {
  const x = w.value!;
  const ic = WAYPOINT_ICONS.find((i) => i.id === id)!;
  // default "<Type> <date>" names follow the type while the waypoint is new
  const name = isNew.value && /^\w[\w /]* \d/.test(x.name) ? `${ic.label} ${new Date().toLocaleDateString()}` : x.name;
  w.value = { ...x, icon: ic.id, color: ic.color, name };
}

async function save() {
  if (!coordsOk.value) return;
  if (isNew.value && !saved) await insertWaypoint(w.value!);
  else await updateWaypoint(w.value!);
  saved = true;
  back();
}
// leaving a new waypoint without saving: discard it, including a photo taken for it
onUnmounted(() => {
  if (isNew.value && !saved && w.value?.photo) void deleteFile(w.value.photo);
});
function cancel() {
  back();
}
function navigate() {
  const x = w.value!;
  const target = { id: x.id, name: x.name, coord: [x.lon, x.lat] as [number, number], mode: travel.value };
  mapBus.setNavTarget(target);
  if (travel.value === 'truck') void openInMapApp(target);
  toMap();
}
async function addPhoto(camera: boolean) {
  try {
    const r = camera
      ? await Camera.takePhoto({ quality: 60, correctOrientation: true })
      : (await Camera.chooseFromGallery({ mediaType: MediaTypeSelection.Photo, quality: 60, limit: 1 })).results[0];
    if (!r) return;
    const blob = await (await fetch(r.webPath ?? r.uri!)).blob();
    const path = `photos/${w.value!.id}-${Date.now()}.jpg`;
    await copyIn({ blob }, path);
    if (w.value!.photo) await deleteFile(w.value!.photo);
    w.value = { ...w.value!, photo: path };
  } catch (e: any) {
    if (!/cancel/i.test(String(e?.message ?? e))) await showAlert('Photo', String(e?.message ?? e));
  }
}
async function remove() {
  if (!(await confirmDialog('Delete waypoint?', w.value!.name, 'Delete', true))) return;
  await deleteWaypoint(w.value!.id);
  back();
}
function showOnMap() {
  mapBus.flyTo({ center: [w.value!.lon, w.value!.lat], zoom: 17 });
  toMap();
}
function scentHere() {
  const c: [number, number] = [w.value!.lon, w.value!.lat];
  mapBus.setScentCone({ origin: c });
  mapBus.flyTo({ center: c, zoom: 16 });
  toMap();
}
</script>

<template>
  <AppPage title="Waypoint">
    <template v-if="w">
      <div class="pad" style="padding: 16px">
        <input ref="nameEl" v-model="w.name" class="ch-input name" aria-label="Name" />
      </div>
      <UiSection title="Navigate here">
        <div class="chips" style="padding: 12px">
          <UiChip v-for="m in modes" :key="m" :label="TRAVEL_MODES[m].label" :active="travel === m" @click="travel = m" />
        </div>
        <div style="padding: 0 12px 12px; display: flex; flex-direction: column; gap: 6px">
          <UiButton :title="travel === 'truck' ? 'Drive there' : 'Start navigation'" :icon="TRAVEL_MODES[travel].icon" @click="navigate" />
          <div class="muted">
            {{
              travel === 'truck'
                ? 'Opens your default map app (Waze, Organic Maps, Google Maps…) for road directions; the line and distance stay on the Cheap Hunter map.'
                : 'Straight-line guidance with live distance and direction. Works with no signal.'
            }}
          </div>
        </div>
      </UiSection>
      <UiSection title="Type">
        <div class="grid">
          <button
            v-for="ic in WAYPOINT_ICONS"
            :key="ic.id"
            class="cell"
            :style="w.icon === ic.id ? { background: ic.color, color: '#fff' } : undefined"
            @click="pickType(ic.id)"
          >
            <MdiIcon :name="ic.icon" :color="w.icon === ic.id ? '#fff' : ic.color" />
            <span>{{ ic.label }}</span>
          </button>
        </div>
      </UiSection>
      <UiSection title="Notes">
        <textarea
          :value="w.notes ?? ''"
          class="ch-input notes"
          placeholder="Wind it works on, entry route, sightings, camera card dates…"
          @input="w.notes = ($event.target as HTMLTextAreaElement).value"
        />
      </UiSection>
      <UiSection title="Photo">
        <img v-if="photoUrl" :src="photoUrl" class="photo" alt="" />
        <div style="display: flex; gap: 8px; padding: 12px">
          <UiButton style="flex: 1" title="Camera" kind="secondary" icon="camera-outline" @click="addPhoto(true)" />
          <UiButton style="flex: 1" title="Library" kind="secondary" icon="image-outline" @click="addPhoto(false)" />
        </div>
      </UiSection>
      <UiSection title="Location">
        <div class="coords">
          <label>
            <span class="muted">Latitude</span>
            <input class="ch-input" :class="{ bad: latErr }" type="text" inputmode="decimal" autocomplete="off" aria-label="Latitude" :value="latText" @input="onCoordInput('lat', $event)" />
            <span v-if="latErr" class="err">{{ latErr }}</span>
          </label>
          <label>
            <span class="muted">Longitude</span>
            <input class="ch-input" :class="{ bad: lonErr }" type="text" inputmode="decimal" autocomplete="off" aria-label="Longitude" :value="lonText" @input="onCoordInput('lon', $event)" />
            <span v-if="lonErr" class="err">{{ lonErr }}</span>
          </label>
        </div>
        <UiRow v-if="settings.coordFormat !== 'dd'" label="Coordinates" :value="formatCoord(w.lon, w.lat, settings.coordFormat)" selectable />
        <UiRow v-if="fromYou && coordsOk" label="From you" :value="fromYou" />
        <UiRow label="Show on map" icon="map-outline" @click="showOnMap" />
        <UiRow label="Show scent cone from here" icon="weather-windy" @click="scentHere" />
      </UiSection>
      <div style="display: flex; gap: 10px; padding: 16px">
        <UiButton v-if="isNew" title="Cancel" kind="secondary" icon="close" @click="cancel" />
        <UiButton v-else title="Delete" kind="danger" icon="trash-can-outline" @click="remove" />
        <UiButton style="flex: 1" title="Save" icon="check" :disabled="!coordsOk" @click="save" />
      </div>
    </template>
  </AppPage>
</template>

<style scoped>
.coords {
  display: flex;
  gap: 10px;
  padding: 12px;
  border-bottom: 1px solid var(--ch-line);
}
.coords label {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.coords .bad {
  border-color: var(--ch-danger);
}
.err {
  font-size: 12px;
  color: var(--ch-danger);
}
.name {
  font-size: 18px;
  font-weight: 600;
}
.grid {
  display: flex;
  flex-wrap: wrap;
  padding: 6px;
}
.cell {
  width: 25%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 2px;
  border-radius: 10px;
  border: 0;
  background: none;
  font-size: 10px;
  color: var(--ch-ink);
  font-family: inherit;
}
.cell span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.notes {
  border: 0;
  min-height: 90px;
  border-radius: 0;
}
.photo {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  display: block;
}
</style>
