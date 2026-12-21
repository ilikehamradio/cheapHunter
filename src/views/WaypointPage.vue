<script setup lang="ts">
import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppPage from '../components/ui/AppPage.vue';
import SpotGameFields from '../components/SpotGameFields.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert, toast } from '../composables/dialogs';
import { openInMapApp } from '../composables/mapApp';
import { useNav } from '../composables/nav';
import { shareSpot } from '../composables/shareSpot';
import { coordLines } from '../lib/coordPhoto';
import { withDefaultTakenAt } from '../lib/game';
import { bearingDeg, degToCardinal, distanceM, formatCoord, formatDistance, formatYards } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { deleteWaypoint, draftWaypoint, getWaypoint, insertWaypoint, updateWaypoint, WAYPOINT_ICONS, type Waypoint } from '../lib/markups';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { copyIn, deleteFile, displayUrl } from '../lib/platform/files';
import { chooseFromGallery } from '../lib/platform/gallery';
import { lastKnownFix } from '../lib/platform/location';
import { copyText } from '../lib/platform/share';
import { settings } from '../lib/settings';

const route = useRoute();
const { back, toMap } = useNav();
/** /spot/new?lon=&lat=[&name=]: a new spot that's only saved when you tap Save. */
const isNew = computed(() => route.params.id === 'new');
let saved = false;
const w = ref<Waypoint | null>(null);
const here = ref<[number, number] | null>(null);
const travel = ref<TravelMode>('walk');
const photoUrls = ref<string[]>([]);
const viewing = ref<string | null>(null);
/** Photo files added / taken out since the screen opened: kept or deleted only on Save. */
const added = new Set<string>();
const removed = new Set<string>();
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
  () => w.value?.photos,
  async (ps) => {
    const urls = await Promise.all((ps ?? []).map((p) => displayUrl(p, 'image/jpeg')));
    photoUrls.value.forEach((u) => u.startsWith('blob:') && URL.revokeObjectURL(u));
    photoUrls.value = urls;
  },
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
  return v === null ? 'Enter a number, e.g. 40.07260' : Math.abs(v) > 90 ? 'Latitude is between -90 and 90' : '';
});
const lonErr = computed(() => {
  const v = parseDeg(lonText.value);
  return v === null ? 'Enter a number, e.g. -89.25970' : Math.abs(v) > 180 ? 'Longitude is between -180 and 180' : '';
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
  const next = { ...x, icon: ic.id, color: ic.color, name };
  // a new spot made a Harvest is taken "now" unless it already has a time; a saved spot is left as it was
  w.value = isNew.value ? withDefaultTakenAt(ic.id, next) : next;
}

async function save() {
  if (!coordsOk.value) return;
  if (isNew.value && !saved) await insertWaypoint(w.value!);
  else await updateWaypoint(w.value!);
  saved = true;
  for (const p of removed) await deleteFile(p);
  back();
}
// leaving without saving: discard photos added here (the spot keeps the ones it had)
onUnmounted(() => {
  if (!saved) for (const p of added) void deleteFile(p);
  photoUrls.value.forEach((u) => u.startsWith('blob:') && URL.revokeObjectURL(u));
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
    const picked = camera
      ? [await Camera.takePhoto({ quality: 60, correctOrientation: true })]
      : (await chooseFromGallery({ mediaType: MediaTypeSelection.Photo, quality: 60, allowMultipleSelection: true, limit: 10 })).results;
    const paths: string[] = [];
    for (const [i, r] of picked.entries()) {
      if (!r) continue;
      const blob = await (await fetch(r.webPath ?? r.uri!)).blob();
      const path = `photos/${w.value!.id}-${Date.now()}-${i}.jpg`;
      await copyIn({ blob }, path);
      added.add(path);
      paths.push(path);
    }
    if (paths.length) w.value = { ...w.value!, photos: [...w.value!.photos, ...paths] };
  } catch (e: any) {
    if (!/cancel/i.test(String(e?.message ?? e))) await showAlert('Photo', String(e?.message ?? e));
  }
}
async function removePhoto(i: number) {
  if (!(await confirmDialog('Remove this photo?', 'It is deleted when you tap Save.', 'Remove', true))) return;
  const p = w.value!.photos[i];
  if (added.delete(p)) await deleteFile(p); // never saved: nothing points at it
  else removed.add(p);
  w.value = { ...w.value!, photos: w.value!.photos.filter((_, k) => k !== i) };
}
async function copyCoords() {
  const line = coordLines(w.value!.lon, w.value!.lat, settings.coordFormat).text.split('\n')[0];
  await copyText(line);
  await toast(`Copied ${line}`);
}
async function remove() {
  if (!(await confirmDialog('Delete spot?', w.value!.name, 'Delete', true))) return;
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
  <AppPage title="Spot">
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
      <SpotGameFields :icon="w.icon" :value="w" :created="isNew ? undefined : w.created" @update="(p) => (w = { ...w!, ...p })" />
      <UiSection title="Notes">
        <textarea
          :value="w.notes ?? ''"
          class="ch-input notes"
          placeholder="Wind it works on, entry route, sightings, camera card dates…"
          @input="w.notes = ($event.target as HTMLTextAreaElement).value"
        />
      </UiSection>
      <UiSection title="Photos">
        <div v-if="photoUrls.length" class="thumbs">
          <div v-for="(u, i) in photoUrls" :key="w.photos[i]" class="thumb">
            <button class="thumb-img" :aria-label="`Photo ${i + 1}`" @click="viewing = u"><img :src="u" alt="" /></button>
            <button class="thumb-x" :aria-label="`Remove photo ${i + 1}`" @click="removePhoto(i)"><MdiIcon name="close" :size="16" color="#fff" /></button>
          </div>
        </div>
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
        <UiRow v-if="coordsOk" label="Copy coordinates" icon="content-copy" @click="copyCoords" />
        <UiRow label="Show on map" icon="map-outline" @click="showOnMap" />
        <UiRow label="Show scent cone from here" icon="weather-windy" @click="scentHere" />
      </UiSection>
      <div style="display: flex; gap: 10px; padding: 16px">
        <UiButton v-if="isNew" title="Cancel" kind="secondary" icon="close" @click="cancel" />
        <UiButton v-if="coordsOk" title="Share" kind="secondary" icon="share-variant-outline" @click="shareSpot(w)" />
        <UiButton v-if="!isNew" title="Delete" kind="danger" icon="trash-can-outline" @click="remove" />
        <UiButton style="flex: 1" title="Save" icon="check" :disabled="!coordsOk" @click="save" />
      </div>
      <div v-if="viewing" class="viewer" role="dialog" aria-label="Photo" @click="viewing = null">
        <img :src="viewing" alt="" />
        <button class="viewer-x" aria-label="Close"><MdiIcon name="close" :size="26" color="#fff" /></button>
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
.thumbs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 4px;
}
.thumb {
  position: relative;
}
.thumb-img {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
}
.thumb-img img {
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  display: block;
  border-radius: 6px;
}
.thumb-x {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 28px;
  height: 28px;
  border-radius: 14px;
  border: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
}
.viewer {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: #000;
  display: flex;
  align-items: center;
  justify-content: center;
}
.viewer img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.viewer-x {
  position: absolute;
  top: calc(env(safe-area-inset-top) + 10px);
  right: 10px;
  border: 0;
  background: rgba(0, 0, 0, 0.5);
  border-radius: 20px;
  padding: 6px;
}
</style>
