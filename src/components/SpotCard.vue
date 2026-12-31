<script setup lang="ts">
/**
 * The selected spot's card on the map (see composables/spotSelection.ts): its icon, name and type, Edit and Move, and
 * quick actions: Navigate, Share (the usual share sheet, with the coordinates; it never includes the forecast-camera
 * link or server data), Measure from here, Forecast (a Trail Camera spot linked to the paired server, admin access key)
 * and Delete (asks first, then Undo in the snackbar: composables/deleteSpot.ts). The close button (or a tap on empty map)
 * unselects the spot. Taps stay on the card: none reach the map below.
 *
 * Edit opens a quick edit inside the card (lib/spotAdjust.ts): the name, and the facing and field of view sliders and
 * boxes, with the label and cone on the main map following live, and Save / Cancel. Save changes the
 * spot on this phone only; a spot linked to a forecast camera says so when the server's copy now differs (renaming
 * the spot never renames the server's camera).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { choose, confirmDialog, toast } from '../composables/dialogs';
import { deleteSpotWithUndo } from '../composables/deleteSpot';
import { openInMapApp } from '../composables/mapApp';
import { shareSpot } from '../composables/shareSpot';
import { facingSummary } from '../lib/facing';
import { cachedProperties, forecastServer, loadPairing } from '../lib/forecastServer';
import { formatCoord, formatDistance } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { iconFor, listWaypoints, spotSummary, type Waypoint } from '../lib/markups';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { settings } from '../lib/settings';
import { currentFix, ensureLocationPermission } from '../lib/platform/location';
import { FAIR_M, STALE_MS } from '../lib/gpsQuality';
import { adjustChanged, adjustValid, moved, movedM, saveAdjust, serverNote, spotAdjust } from '../lib/spotAdjust';
import { camerasWithPlace, linkedCameras, linkState, suggestLink } from '../lib/spotLink';
import FacingEditor from './FacingEditor.vue';
import UiButton from './ui/UiButton.vue';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ spot: Waypoint }>();
const emit = defineEmits<{ close: []; measure: []; adjust: []; saved: [] }>();
const router = useIonRouter();

const ic = computed(() => iconFor(props.spot.icon));
const sub = computed(() => [spotSummary(props.spot), facingSummary(props.spot.icon, props.spot.facing, props.spot.fov)].filter(Boolean).join(' · '));
const coords = computed(() => formatCoord(props.spot.lon, props.spot.lat, settings.coordFormat));
/** Admin access key only, a Trail Camera spot linked to a camera on the paired server. */
const forecastCamera = computed(() =>
  forecastServer.pairing?.role === 'admin' && linkState(props.spot, forecastServer.pairing) === 'linked' ? props.spot.serverCamera : null,
);

async function navigate() {
  const s = props.spot;
  const mode = await choose<TravelMode>(
    `Navigate to ${s.name}`,
    (Object.keys(TRAVEL_MODES) as TravelMode[]).map((k) => ({ text: TRAVEL_MODES[k].label, value: k })),
  );
  if (!mode) return;
  const target = { id: s.id, name: s.name, coord: [s.lon, s.lat] as [number, number], mode };
  mapBus.setNavTarget(target);
  if (mode === 'truck') void openInMapApp(target);
}
const share = () => shareSpot(props.spot);
// the map can be the first page opened: load the pairing here too, or a linked camera's card lacks Forecast
onMounted(() => {
  if (!forecastServer.loaded && !forecastServer.pairing) void loadPairing();
});
const forecast = () => router.push(`/forecast?${new URLSearchParams({ camera: forecastCamera.value! })}`);
/** Delete: asks first, then Undo in the snackbar (the card closes as the spot goes; Undo selects it again). */
const remove = () => deleteSpotWithUndo(props.spot, { onBack: (w) => mapBus.selectSpot(w.id) });

// ---------- quick edit: facing and field of view ----------
/** The panel is open on this spot. */
const adjusting = computed(() => spotAdjust.editing?.id === props.spot.id ? spotAdjust.editing : null);
const changed = computed(() => adjustChanged(adjusting.value));
const nameOk = computed(() => adjustValid(adjusting.value));
/** A linked camera renamed: the server's camera keeps its own name. */
const linkedRename = computed(
  () => !!adjusting.value && linkState(props.spot, forecastServer.pairing) === 'linked' && adjusting.value.name.trim() !== adjusting.value.was.name,
);
const onName = (e: Event) => spotAdjust.setName((e.target as HTMLInputElement).value);
/** After a quick save on a linked camera: where to send it to the server. Cleared on another spot. */
const note = ref<string | null>(null);
watch(() => props.spot.id, () => (note.value = null));
function startAdjust() {
  note.value = null;
  spotAdjust.open(props.spot);
  emit('adjust');
}
/**
 * "All details": the spot page (type, notes, photos and the rest). Changes made here first are saved on the way, with
 * no "Keep your changes?" sheet (A14), as a tap on the map does; a blank name keeps the quick edit open and says so.
 */
async function allDetails() {
  const id = props.spot.id;
  if (adjustChanged(adjusting.value)) {
    if (!nameOk.value) return void toast('Give the spot a name to save it, or tap Cancel');
    if (!(await saveAdjust())) return;
    emit('saved');
  } else spotAdjust.cancel();
  router.push(`/spot/${id}`);
}

// ---------- move: drag the spot on the main map by its offset handle (MapPage draws it) ----------
const moving = computed(() => adjusting.value?.moving ?? null);
/** The card's Move: move mode is the whole quick edit (Save saves the new place; Cancel puts it back and closes). */
function startMoveFromCard() {
  note.value = null;
  spotAdjust.open(props.spot);
  spotAdjust.startMove(true);
  emit('adjust');
}
function startMoveInPanel() {
  spotAdjust.startMove(false);
  emit('adjust');
}
const liveCoords = computed(() => (adjusting.value ? formatCoord(adjusting.value.lon, adjusting.value.lat, settings.coordFormat) : ''));
const movedText = computed(() => (adjusting.value && moved(adjusting.value) ? `moved ${formatDistance(movedM(adjusting.value), settings.units)}` : 'not moved yet'));
const locating = ref(false);
async function toMyLocation() {
  const move = moving.value;
  if (!move || locating.value) return;
  locating.value = true;
  try {
    if (!(await ensureLocationPermission())) return void toast('Allow location access to move this spot.');
    const fix = await currentFix(true);
    if (moving.value !== move) return;
    if (!fix || !(Math.abs(fix.lon) <= 180 && Math.abs(fix.lat) <= 90) ||
        fix.accuracy == null || !(fix.accuracy > 0 && fix.accuracy <= FAIR_M) ||
        !(fix.time <= Date.now() && Date.now() - fix.time <= STALE_MS)) {
      return void toast('No recent, accurate GPS fix. Try again in an open area.');
    }
    const destination = formatCoord(fix.lon, fix.lat, settings.coordFormat);
    const accuracy = formatDistance(fix.accuracy, settings.units);
    if (!(await confirmDialog('Move this spot?', `${destination} (±${accuracy}). Move the spot to this GPS reading?`, 'Move'))) return;
    if (moving.value !== move) return;
    if (Date.now() - fix.time > STALE_MS) return void toast('GPS reading expired. Try again.');
    spotAdjust.setPos([fix.lon, fix.lat]);
    emit('adjust');
  } catch {
    void toast('Location unavailable. Check GPS and location permission.');
  } finally {
    locating.value = false;
  }
}
async function saveQuick() {
  const linkedAsAdmin = forecastServer.pairing?.role === 'admin' && linkState(props.spot, forecastServer.pairing) === 'linked';
  const r = await saveAdjust();
  if (!r) return;
  emit('saved');
  if (r.saved.lat !== r.was.lat || r.saved.lon !== r.was.lon) note.value = await linkHint(r.saved);
  if (!linkedAsAdmin) return;
  // the server's copy as it last sent it (kept on the phone): no request is made here
  const cam = camerasWithPlace(await cachedProperties().catch(() => null)).find((c) => c.camera === r.saved.serverCamera);
  note.value = serverNote(true, r.saved, r.was, cam);
}
/**
 * After a quick move of an unlinked camera spot (admin access key): a camera on the server now within reach (the spot
 * page's suggestion rule) is pointed out; linking stays on the spot page. From the copy kept on the phone only.
 */
async function linkHint(saved: Waypoint): Promise<string | null> {
  const p = forecastServer.pairing;
  if (!p || p.role !== 'admin' || linkState(saved, p) !== 'unlinked') return null;
  const cams = camerasWithPlace(await cachedProperties().catch(() => null));
  const s = cams.length ? suggestLink(saved, cams, linkedCameras(await listWaypoints(), p, saved.id)) : null;
  return s ? `"${s.camera.name}" on your server is ${formatDistance(s.meters, settings.units)} away: link it from Edit.` : null;
}
</script>

<template>
  <!-- .stop on every pointer event: a tap on the card (buttons or the gaps between them) never reaches the map -->
  <div
    class="map-card spot-card"
    :class="{ adjusting: !!adjusting }"
    role="region"
    :aria-label="`Selected spot: ${spot.name}`"
    data-test="spot-card"
    @click.stop
    @dblclick.stop
    @pointerdown.stop
    @mousedown.stop
    @touchstart.stop
    @touchend.stop
    @contextmenu.stop.prevent
  >
    <div class="head">
      <span class="spot-icon" :style="{ background: spot.color || ic.color }"><MdiIcon :name="ic.icon" :size="20" color="#fff" /></span>
      <div class="head-text" style="flex: 1; min-width: 0">
        <template v-if="!adjusting">
          <div class="title">{{ spot.name }}</div>
          <div class="sub">{{ sub }}</div>
          <div class="sub coords">{{ coords }}</div>
        </template>
        <template v-else-if="moving">
          <div class="title">Moving {{ spot.name }}</div>
          <div class="sub coords" data-test="move-coords">{{ liveCoords }}</div>
          <div class="sub moved" data-test="move-distance">{{ movedText }}</div>
        </template>
        <template v-else>
          <!-- the name and Move on one row (no row of their own for the place: a short phone keeps the sliders in view) -->
          <div class="name-row">
          <input
            class="ch-input name-in"
            :class="{ bad: !nameOk }"
            :value="adjusting.name"
            aria-label="Name"
            autocomplete="off"
            enterkeyhint="done"
            data-test="quick-name"
            @input="onName"
          />
          <button class="adjust small" data-test="panel-move" aria-label="Move the spot on the map" @click="startMoveInPanel">
            <MdiIcon name="cursor-move" :size="18" />Move
          </button>
          </div>
          <p v-if="moved(adjusting)" class="sub coords moved-line" data-test="quick-moved">{{ liveCoords }} · {{ movedText }}</p>
          <p v-if="!nameOk" class="err" data-test="quick-name-err">Give the spot a name.</p>
          <p v-else-if="linkedRename" class="hint" data-test="quick-name-hint">Renames the spot on this phone; your server's camera keeps its name.</p>
        </template>
      </div>
      <button v-if="!adjusting" class="icon-btn close" aria-label="Close spot" data-test="spot-close" @click="emit('close')"><MdiIcon name="close" /></button>
    </div>
    <!-- one Edit: the quick edit (name, facing, field of view, place) right here, with "All details" inside it; Move
         drags it on the map. Outside the scrolling details, so a short phone never hides them -->
    <div v-if="!adjusting" class="pills">
      <button class="adjust" data-test="spot-edit" aria-label="Edit spot" @click="startAdjust">
        <MdiIcon name="pencil-outline" :size="18" />Edit
      </button>
      <button class="adjust" data-test="spot-move" aria-label="Move the spot on the map" @click="startMoveFromCard">
        <MdiIcon name="cursor-move" :size="18" />Move
      </button>
    </div>
    <template v-if="moving">
      <UiButton title="Move to my current position" :loading="locating" icon="crosshairs-gps" kind="secondary" data-test="move-gps" @click="toMyLocation" />
      <p class="hint move-hint">Drag the yellow knob. The crosshair is the spot's exact place.</p>
      <div class="adjust-acts">
        <UiButton style="flex: 1" title="Cancel" kind="secondary" data-test="move-cancel" @click="spotAdjust.cancelMove()" />
        <UiButton
          v-if="moving.fromCard"
          style="flex: 1"
          title="Save"
          icon="check"
          data-test="move-save"
          :disabled="!changed || !nameOk"
          @click="saveQuick"
        />
        <UiButton v-else style="flex: 1" title="Done" icon="check" data-test="move-done" @click="spotAdjust.doneMove()" />
      </div>
    </template>
    <template v-else-if="adjusting">
      <div class="adjust-panel" data-test="spot-adjust-panel">
        <FacingEditor
          compact
          :model-value="adjusting.facing"
          :fov="adjusting.fov"
          :icon="spot.icon"
          :color="spot.color || ic.color"
          @update:model-value="spotAdjust.setFacing"
          @update:fov="spotAdjust.setFov"
        />
      </div>
      <!-- always in sight at the card's foot (the panel above scrolls): Cancel, All details (the spot page: type, notes,
           photos) and Save, sharing the width so Save never runs past the card's edge on a 320 px phone -->
      <div class="adjust-acts quick-acts">
        <UiButton style="flex: 1" title="Cancel" kind="secondary" data-test="quick-cancel" @click="spotAdjust.cancel()" />
        <button class="details-link" aria-label="All details: type, notes, photos" data-test="quick-details" @click="allDetails">
          All details<MdiIcon name="chevron-right" :size="18" />
        </button>
        <UiButton style="flex: 1" title="Save" icon="check" data-test="quick-save" :disabled="!changed || !nameOk" @click="saveQuick" />
      </div>
    </template>
    <div v-else class="spot-acts">
      <button class="act" data-test="spot-nav" @click="navigate"><MdiIcon name="navigation-variant" :size="22" />Navigate</button>
      <button class="act" data-test="spot-share" @click="share"><MdiIcon name="share-variant-outline" :size="22" />Share</button>
      <button class="act" data-test="spot-measure" @click="emit('measure')"><MdiIcon name="ruler" :size="22" />Measure</button>
      <button v-if="forecastCamera" class="act" data-test="spot-forecast" @click="forecast"><MdiIcon name="paw" :size="22" />Forecast</button>
      <button class="act danger" :aria-label="`Delete ${spot.name}`" data-test="spot-delete" @click="remove"><MdiIcon name="trash-can-outline" :size="22" />Delete</button>
    </div>
    <p v-if="note && !adjusting" class="note" data-test="quick-note">{{ note }}</p>
  </div>
</template>

<style scoped>
.spot-card {
  flex-direction: column;
  gap: 0;
  padding: 14px 10px 8px 14px;
  /* never taller than the room MapPage leaves under the map buttons (--card-room): the quick edit's panel scrolls
     first, then the whole card */
  max-height: var(--card-room, 70vh);
  box-sizing: border-box;
}
/* Direction: a pill big enough for a gloved thumb */
.adjust {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 40px;
  padding: 0 14px; /* Edit and Move side by side on a 320 px phone */
  margin: 6px 0 -2px;
  border: 1.5px solid var(--ch-brand);
  border-radius: 20px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
}
.pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  flex-shrink: 0;
  padding-left: 50px; /* under the name, past the icon */
}
.name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.name-row .name-in {
  flex: 1 1 auto;
  min-width: 0;
}
.adjust.small {
  margin: 0;
  padding: 0 12px;
}
.moved-line {
  margin: 3px 0 0;
}
.moved {
  font-weight: 700;
  color: var(--ch-ink);
}
.move-hint {
  margin: 6px 4px 0 0;
}
.name-in {
  width: 100%;
  box-sizing: border-box;
  font-size: 16px;
  font-weight: 700;
  min-height: 44px;
}
.name-in.bad {
  border-color: var(--ch-danger);
}
.err,
.hint {
  margin: 3px 0 0;
  font-size: 12px;
}
.err {
  color: var(--ch-danger);
}
.hint {
  color: var(--ch-sub);
}
.adjust:active {
  background: var(--ch-line);
}
/* quick edit open: a slimmer header, so the sliders get the room (short screens) */
.spot-card.adjusting {
  padding-top: 10px;
}
.adjusting .head {
  align-items: center;
}
.adjusting .spot-icon {
  width: 30px;
  height: 30px;
}
.adjusting .title {
  margin-top: 0;
  font-size: 16px;
}
.adjust-panel {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  margin-top: 4px;
  padding-right: 4px;
}
.adjust-acts {
  display: flex;
  gap: 10px;
  padding: 6px 4px 2px 0;
  flex-shrink: 0;
}
/* the quick edit's foot: a line above it shows the panel scrolls under it; each button may shrink, All details wraps */
.quick-acts {
  gap: 6px;
  margin-top: 2px;
  border-top: 1px solid var(--ch-line);
}
.quick-acts > * {
  min-width: 0;
}
.quick-acts :deep(.ui-btn) {
  padding: 8px 8px;
  min-height: 44px;
}
/* a short phone (320 x 568): a slimmer name box, so the sliders get the room */
@media (max-height: 700px) {
  .adjusting .name-in {
    min-height: 40px;
  }
}
.note {
  margin: 6px 4px 2px 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.head {
  display: flex;
  gap: 12px;
}
/* a card capped short (small phone, long name): the name and details scroll; the icon, the ✕ and the action row below
   stay in sight */
.spot-card:not(.adjusting) > .head {
  flex: 0 1 auto;
  min-height: 0;
}
.spot-card:not(.adjusting) > .head > .head-text {
  overflow-y: auto;
  overscroll-behavior: contain;
}
.spot-acts,
.note {
  flex-shrink: 0;
}
.spot-icon {
  width: 38px;
  height: 38px;
  border-radius: 19px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.coords {
  font-variant-numeric: tabular-nums;
  user-select: text;
}
/* the actions in one row, icon over label, sharing the width so they fit a 360 px phone */
.spot-acts {
  display: flex;
  gap: 2px;
  margin-top: 8px;
}
.act {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  white-space: nowrap;
  align-items: center;
  gap: 3px;
  padding: 6px 4px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--ch-brand-ink);
  font-weight: 600;
  font-size: 12px;
  font-family: inherit;
}
.act:active {
  background: var(--ch-line);
}
/* Delete: red, at the end of the row, away from Navigate */
.act.danger {
  color: var(--ch-danger);
}
/* the quick edit's way to the spot page: a plain text link, thumb-sized, between Cancel and Save */
.details-link {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  min-height: 44px;
  padding: 0 2px;
  text-align: center;
  line-height: 1.15;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.details-link:active {
  background: var(--ch-line);
}
/* a big, plain close target: the only way (with Android back) to unselect the spot */
.close {
  width: 40px;
  height: 40px;
  margin: -8px -2px 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
