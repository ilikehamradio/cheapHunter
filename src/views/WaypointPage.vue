<script setup lang="ts">
import { MediaTypeSelection } from '@capacitor/camera';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useBackButton } from '@ionic/vue';
import { useRoute } from 'vue-router';
import CameraLinkPanel from '../components/CameraLinkPanel.vue';
import CameraLinkPicker from '../components/CameraLinkPicker.vue';
import FacingEditor from '../components/FacingEditor.vue';
import AppPage from '../components/ui/AppPage.vue';
import SpotGameFields from '../components/SpotGameFields.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { choose, confirmDialog, showAlert, toast } from '../composables/dialogs';
import { deleteSpotWithUndo } from '../composables/deleteSpot';
import { openInMapApp } from '../composables/mapApp';
import { useNav } from '../composables/nav';
import { usePageShowing } from '../composables/pageShowing';
import { shareSpot } from '../composables/shareSpot';
import { coordLines } from '../lib/coordPhoto';
import { normalizeFacing, normalizeFov } from '../lib/facing';
import { cachedProperties, explainError, forecastServer, getProperties, loadPairing, type ServerProperty } from '../lib/forecastServer';
import { withDefaultTakenAt } from '../lib/game';
import { bearingDeg, degToCardinal, distanceM, formatCoord, formatDistance, formatYards } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import {
  draftWaypoint, getWaypoint, insertWaypoint, listWaypoints, spotNameOk, updateWaypoint, WAYPOINT_ICONS, type Waypoint,
} from '../lib/markups';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { copyIn, deleteFile, displayUrl } from '../lib/platform/files';
import { chooseFromGallery, openCamera } from '../lib/platform/gallery';
import { lastKnownFix } from '../lib/platform/location';
import { copyText } from '../lib/platform/share';
import { pinOnMap } from '../lib/incomingLocation';
import { settings } from '../lib/settings';
import { spotEditorOpened } from '../lib/spotEdits';
import { camerasWithPlace, linkedCameras, linkState, serverIdOf, suggestLink } from '../lib/spotLink';
import { useDialogFocus } from '../composables/dialogFocus';

const route = useRoute();
const { back, push, toMap } = useNav();
/** /spot/new?lon=&lat=[&name=]: a new spot that's only saved when you tap Save. */
const isNew = computed(() => route.params.id === 'new');
/** This new spot is a place another app shared (lib/incomingLocation.ts): its coordinates and "see it on the map first" are at the top. */
const fromShare = ref(false);
let saved = false;
const w = ref<Waypoint | null>(null);
/** The link names a spot that isn't on this phone (deleted, or an old or someone else's link). */
const missing = ref(false);
const here = ref<[number, number] | null>(null);
const travel = ref<TravelMode>('walk');
const photoUrls = ref<string[]>([]);
const viewing = ref<string | null>(null);
// the photo, full screen: the keyboard goes to its ✕ and stays there, Esc closes it, the focus goes back to the photo
const viewerEl = ref<HTMLElement | null>(null);
useDialogFocus(viewerEl, { trap: true, active: viewing, onEscape: () => (viewing.value = null) });
/** Photo files added / taken out since the screen opened: kept or deleted only on Save. */
const added = new Set<string>();
const removed = new Set<string>();
const nameEl = ref<HTMLInputElement | null>(null);
/** The spot as it opened: anything different (or photos added / taken out) is an unsaved change. */
let snapshot = '';

/** What this screen was opened for. Back from a screen opened over it (photos shared meanwhile) must not load it afresh: that would drop unsaved changes. */
let openedFor = '';
watch(
  () => route.params.id as string | undefined,
  async (id) => {
    if (!id) return;
    const what = JSON.stringify([id, route.query.lon, route.query.lat, route.query.name]);
    if (what === openedFor) return;
    openedFor = what;
    if (!forecastServer.loaded) await loadPairing();
    if (id === 'new') {
      const lon = Number(route.query.lon);
      const lat = Number(route.query.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return back();
      fromShare.value = route.query.from === 'share';
      const name = typeof route.query.name === 'string' ? route.query.name : undefined;
      // "Add a spot for this camera" (Spots list, admin access key): a Trail Camera spot at the camera, linked to it
      const type = route.query.type === 'camera' ? 'camera' : 'pin';
      const d = draftWaypoint(lon, lat, type, name);
      d.facing = normalizeFacing(route.query.facing);
      if (d.facing !== null) d.fov = normalizeFov(route.query.fov);
      const p = forecastServer.pairing;
      if (type === 'camera' && p && typeof route.query.camera === 'string' && route.query.camera) {
        d.serverCamera = route.query.camera;
        d.serverId = serverIdOf(p);
      }
      w.value = d;
    } else {
      w.value = await getWaypoint(id);
    }
    missing.value = !w.value;
    if (!w.value) return;
    snapshot = JSON.stringify(w.value);
    // a shared place: no keyboard over the screen before it's been read
    if (isNew.value && !fromShare.value) setTimeout(() => nameEl.value?.select(), 350);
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

// ---------- facing and field of view (optional, every type) ----------
function setFacing(v: number | null) {
  w.value = { ...w.value!, facing: v };
}
function setFov(v: number | null) {
  w.value = { ...w.value!, fov: v };
}

// ---------- link to a forecast camera (optional: only with a server paired, Trail Camera spots only) ----------
const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');
const link = computed(() => (w.value ? linkState(w.value, pairing.value) : 'none'));
const properties = ref<ServerProperty[] | null>(null);
/** The camera list came from the server just now (not only the saved copy). */
const propsFresh = ref(false);
/** The camera list fetch is done (fetched, or failed). */
const propsChecked = ref(false);
const propsErr = ref<string | null>(null);
const propsLoading = ref(false);
const otherLinks = ref<Set<string>>(new Set());
const picking = ref(false);
/** The suggestion was turned down on this visit. */
const notNow = ref(false);
let propsFor = '';

async function loadCameras() {
  const p = pairing.value;
  if (!p) return;
  const who = `${p.url} ${p.token}`;
  if (propsFor === who) return;
  propsFor = who;
  propsLoading.value = true;
  propsChecked.value = false;
  properties.value = await cachedProperties();
  otherLinks.value = linkedCameras(await listWaypoints(), p, w.value?.id);
  try {
    properties.value = await getProperties();
    propsFresh.value = true;
    propsErr.value = null;
  } catch (e) {
    propsErr.value = explainError(e);
  } finally {
    propsLoading.value = false;
    propsChecked.value = true;
  }
}
// only for a camera spot with a server paired: a spot of another type never contacts the server
watch(link, (l) => l !== 'none' && l !== 'other-server' && void loadCameras(), { immediate: true });

const cams = computed(() => camerasWithPlace(properties.value));
/** Admin only (only the admin's list has locations): the one camera clearly at this spot, within 50 m. */
const suggestion = computed(() => {
  if (link.value !== 'unlinked' || !admin.value || notNow.value || !w.value || !coordsOk.value) return null;
  return suggestLink(w.value, cams.value, otherLinks.value);
});
const suggestText = computed(() => {
  const s = suggestion.value;
  if (!s) return '';
  const d = s.meters < 1 ? 'right at' : `${formatDistance(s.meters, settings.units)} from`;
  return `This spot is ${d} “${s.camera.name}”. Link?`;
});
async function linkTo(camera: string) {
  const p = pairing.value;
  if (!p || !w.value) return;
  picking.value = false;
  w.value = { ...w.value, serverCamera: camera, serverId: serverIdOf(p) };
  await toast(isNew.value ? 'Linked. Tap Save to keep the spot.' : 'Linked. Tap Save to keep it.');
}
async function unlink() {
  if (!(await confirmDialog('Unlink this camera?', 'The spot stays; it just stops showing the forecast camera. Tap Save to keep the change.', 'Unlink'))) return;
  w.value = { ...w.value!, serverCamera: null, serverId: null };
}
function adopt(take: Partial<Pick<Waypoint, 'lat' | 'lon' | 'facing' | 'fov'>>) {
  w.value = { ...w.value!, ...take };
  if (take.lat !== undefined) {
    latText.value = take.lat.toFixed(6);
    lonText.value = take.lon!.toFixed(6);
  }
}
async function savedToServer() {
  propsFor = '';
  await loadCameras();
}

/** A spot needs a name (spotNameOk); shown once Save was tried with none. */
const nameMissing = ref(false);
async function save(then: () => void = fromShare.value ? showSaved : back) {
  if (!coordsOk.value) return;
  if (!spotNameOk(w.value!.name)) {
    nameMissing.value = true;
    nameEl.value?.focus();
    return;
  }
  w.value = { ...w.value!, name: w.value!.name.trim() };
  if (isNew.value && !saved) await insertWaypoint(w.value!);
  else await updateWaypoint(w.value!);
  saved = true;
  for (const p of removed) await deleteFile(p);
  then();
}
/** A saved shared place: the map opens on it, picked. (Back would leave the user in another screen, not knowing it's there.) */
function showSaved() {
  mapBus.setSearchPin(null);
  mapBus.flyTo({ center: [w.value!.lon, w.value!.lat], zoom: Math.max(mapBus.zoom, 16), spotId: w.value!.id });
  toMap();
}
/** The shared place on the map with a pin and its land, nothing saved; Mark spot there opens this screen again. */
function seeOnMap() {
  const c: [number, number] = [w.value!.lon, w.value!.lat];
  const name = typeof route.query.name === 'string' ? route.query.name : null;
  void leave(() => {
    if (saved) return showSaved();
    pinOnMap(c, name);
    toMap();
  });
}
// another place shared while this spot is open: unsaved changes are asked about, never dropped (lib/spotEdits.ts)
const closed = spotEditorOpened({
  settle: async () => {
    let go = false;
    await leave(() => (go = true), 'Another place was shared with Cheap Hunter.');
    return go;
  },
});
onUnmounted(closed);
// leaving without saving: discard photos added here (the spot keeps the ones it had)
onUnmounted(() => {
  if (!saved) for (const p of added) void deleteFile(p);
  photoUrls.value.forEach((u) => u.startsWith('blob:') && URL.revokeObjectURL(u));
});
/** Something on this screen differs from what's saved. */
function changed(): boolean {
  if (saved || !w.value) return false;
  return added.size > 0 || removed.size > 0 || JSON.stringify(w.value) !== snapshot;
}
/**
 * Leaving the screen (Back, Android back, Cancel, or an action that opens the map): with unsaved changes, ask first
 * ("Keep your changes?", like the spot card's quick edit). Save saves and leaves, Discard leaves, dismissed stays.
 */
async function leave(go: () => void = back, why?: string) {
  if (!changed()) return go();
  const valid = coordsOk.value && spotNameOk(w.value!.name);
  const pick = await choose<'save' | 'discard'>('Keep your changes?', [
    ...(valid ? [{ text: 'Save', value: 'save' as const }] : []),
    { text: 'Discard', value: 'discard', destructive: true },
  ], ...(why ? [{ subHeader: why }] : []));
  if (pick === 'save') {
    await save(go);
  } else if (pick === 'discard') go();
}
// Android back: the same question (above the router's own back)
const showing = usePageShowing();
useBackButton(100, (next) => {
  if (!showing()) next();
  else if (viewing.value) viewing.value = null;
  else if (picking.value) picking.value = false;
  else void leave();
});
function cancel() {
  void leave();
}
function navigate() {
  const x = w.value!;
  const target = { id: x.id, name: x.name, coord: [x.lon, x.lat] as [number, number], mode: travel.value };
  void leave(() => {
    mapBus.setNavTarget(target);
    if (travel.value === 'truck') void openInMapApp(target);
    toMap();
  });
}
async function addPhoto(camera: boolean) {
  try {
    const picked = camera
      ? [await openCamera({ quality: 60, correctOrientation: true })]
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
/** Delete: asks first, goes back, and offers Undo there (like the map's spot card and the Spots list). */
async function remove() {
  await deleteSpotWithUndo(w.value!, {
    onGone: () => {
      // gone: nothing left to ask about; photos added on this visit were never saved with it
      for (const p of added) void deleteFile(p);
      added.clear();
      saved = true;
      back();
    },
  });
}
function showOnMap() {
  // a new, unsaved spot is not on the map yet: nothing to select
  const c: [number, number] = [w.value!.lon, w.value!.lat];
  const id = w.value!.id;
  void leave(() => {
    // a new, unsaved spot is not on the map yet: nothing to select
    mapBus.flyTo({ center: c, zoom: 17, spotId: isNew.value && !saved ? undefined : id });
    toMap();
  });
}
function scentHere() {
  const c: [number, number] = [w.value!.lon, w.value!.lat];
  void leave(() => {
    mapBus.setScentCone({ origin: c, name: w.value!.name });
    mapBus.flyTo({ center: c, zoom: 16 });
    toMap();
  });
}
</script>

<template>
  <AppPage :title="isNew ? 'Add a spot' : 'Spot'" :on-back="() => void leave()">
    <template v-if="w">
      <div class="pad" style="padding: 16px">
        <input ref="nameEl" v-model="w.name" class="ch-input name" aria-label="Name" data-test="spot-name" @input="nameMissing = false" />
        <p v-if="nameMissing" class="name-err" data-test="spot-name-err">Give the spot a name.</p>
        <div v-if="fromShare && coordsOk" class="from-share" data-test="from-share">
          <p>Shared place: <b>{{ formatCoord(w.lon, w.lat, settings.coordFormat) }}</b>. Tap Save to keep it as a spot.</p>
          <UiButton title="See it on the map first" kind="secondary" icon="map-outline" data-test="see-on-map" @click="seeOnMap" />
        </div>
      </div>
      <UiSection title="Type">
        <div class="grid">
          <button
            v-for="ic in WAYPOINT_ICONS"
            :key="ic.id"
            class="cell"
            :style="w.icon === ic.id ? { background: ic.color, color: '#fff' } : undefined"
            @click="pickType(ic.id)"
          >
            <MdiIcon :name="ic.icon" :size="28" :color="w.icon === ic.id ? '#fff' : ic.color" />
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
        <div style="display: flex; flex-wrap: wrap; gap: 8px; padding: 12px">
          <UiButton style="flex: 1" title="Camera" kind="secondary" icon="camera-outline" @click="addPhoto(true)" />
          <UiButton style="flex: 1" title="Library" kind="secondary" icon="image-outline" @click="addPhoto(false)" />
        </div>
      </UiSection>
      <UiSection title="Facing (optional)" data-test="facing-section">
        <FacingEditor
          :model-value="w.facing"
          :fov="w.fov"
          :icon="w.icon"
          :color="w.color"
          :lon="coordsOk ? w.lon : undefined"
          :lat="coordsOk ? w.lat : undefined"
          @update:model-value="setFacing"
          @update:fov="setFov"
          movable
          @move="(c) => adopt({ lon: c[0], lat: c[1] })"
        />
      </UiSection>
      <UiSection v-if="link !== 'none'" title="Forecast camera" data-test="camlink-section">
        <template v-if="link === 'unlinked'">
          <div v-if="suggestion" class="suggest" data-test="camlink-suggest">
            <MdiIcon name="map-marker-radius-outline" :size="22" color="var(--ch-brand-ink)" />
            <div class="suggest-text">{{ suggestText }}</div>
            <div class="suggest-btns">
              <UiButton title="Link" icon="link-variant" data-test="camlink-suggest-yes" @click="linkTo(suggestion.camera.camera)" />
              <UiButton title="Not now" kind="ghost" data-test="camlink-suggest-no" @click="notNow = true" />
            </div>
          </div>
          <UiRow icon="link-variant" label="Link to forecast camera" sub="See this camera's odds, sightings and photos here" data-test="camlink-open" @click="picking = true" />
        </template>
        <CameraLinkPanel
          v-else-if="link === 'linked'"
          :spot="w"
          :properties="properties"
          :properties-fresh="propsFresh"
          :checked="propsChecked"
          @unlink="unlink"
          @adopt="adopt"
          @saved="savedToServer"
        />
        <template v-else>
          <UiRow icon="cctv-off" label="Linked to a camera on another server" sub="The forecast server paired now isn't the one this spot was linked to." data-test="camlink-other" />
          <div style="padding: 12px"><UiButton title="Unlink" kind="secondary" icon="link-variant-off" @click="unlink" /></div>
        </template>
      </UiSection>
      <CameraLinkPicker
        v-if="picking"
        :spot="w"
        :properties="properties"
        :linked="otherLinks"
        :loading="propsLoading"
        :error="propsErr"
        @pick="linkTo"
        @close="picking = false"
      />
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
        <UiRow v-if="!isNew" label="Delete spot" icon="trash-can-outline" icon-color="var(--ch-danger)" data-test="spot-delete" @click="remove" />
      </UiSection>
      <div v-if="viewing" ref="viewerEl" class="viewer" role="dialog" aria-modal="true" aria-label="Photo" data-test="spot-photo-viewer" @click="viewing = null">
        <img :src="viewing" alt="" />
        <button class="viewer-x" type="button" aria-label="Close" data-test="spot-photo-close"><MdiIcon name="close" :size="26" color="#fff" /></button>
      </div>
    </template>
    <UiEmpty
      v-if="missing && !w"
      icon="map-marker-off-outline"
      title="This spot isn't on this phone"
      body="It may have been deleted, or the link is from someone else's phone."
      data-test="spot-missing"
    >
      <div class="missing-btns">
        <UiButton title="Back to the map" icon="map-outline" @click="toMap()" />
        <UiButton title="All spots" kind="secondary" icon="format-list-bulleted" @click="push('/spots')" />
      </div>
    </UiEmpty>
    <template v-if="w" #footer>
      <!-- fixed at the bottom, glove-sized: Save is always one tap away -->
      <div class="save-bar" data-test="save-bar">
        <UiButton v-if="isNew" class="bar-btn" title="Cancel" kind="secondary" icon="close" @click="cancel" />
        <UiButton v-else-if="coordsOk" class="bar-btn" title="Share" kind="secondary" icon="share-variant-outline" @click="shareSpot(w)" />
        <UiButton class="bar-btn save" title="Save" icon="check" :disabled="!coordsOk" data-test="spot-save" @click="save()" />
      </div>
    </template>
  </AppPage>
</template>

<style scoped>
.from-share {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
}
.from-share p {
  margin: 0;
  font-size: 14px;
  line-height: 1.4;
}
.missing-btns {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  width: 100%;
  max-width: 320px;
}
.save-bar {
  display: flex;
  gap: 10px;
  padding: 10px 16px;
}
.bar-btn {
  min-height: 52px;
}
.bar-btn.save {
  flex: 1;
}
.suggest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
  background: var(--ch-soft, transparent);
}
.suggest-text {
  flex: 1;
  min-width: 180px;
  font-weight: 600;
}
.suggest-btns {
  display: flex;
  gap: 8px;
}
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
.name-err {
  margin: 6px 2px 0;
  font-size: 13px;
  color: var(--ch-danger);
}
/* three across (two with large text), labels that wrap to two lines: full words, nothing clipped */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(max(30%, 8ch), 1fr));
  gap: 2px;
  padding: 6px;
}
.cell {
  min-height: 70px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 4px;
  padding: 10px 4px;
  border-radius: 10px;
  border: 0;
  background: none;
  font-size: 14px;
  line-height: 1.25;
  color: var(--ch-ink);
  font-family: inherit;
}
.cell span {
  text-align: center;
  hyphens: auto;
  overflow-wrap: break-word;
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
