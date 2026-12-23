<script setup lang="ts">
/**
 * The selected spot's card on the map (see composables/spotSelection.ts): its icon, name and type, and quick actions:
 * Navigate, Copy coordinates, Share (the usual share sheet, which never includes the forecast-camera link or server
 * data), Measure from here, Forecast (a Trail Camera spot linked to the paired server, admin key) and Edit. The close
 * button (or a tap on empty map) unselects the spot. Taps stay on the card: none reach the map below.
 *
 * Adjust opens a quick edit inside the card (lib/spotAdjust.ts): the name, and the facing and field of view sliders and
 * boxes of the spot page, with the label and cone on the main map following live, and Save / Cancel. Save changes the
 * spot on this phone only; a spot linked to a forecast camera says so when the server's copy now differs (renaming
 * the spot never renames the server's camera).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { choose, toast } from '../composables/dialogs';
import { openInMapApp } from '../composables/mapApp';
import { shareSpot } from '../composables/shareSpot';
import { coordLines } from '../lib/coordPhoto';
import { facingSummary } from '../lib/facing';
import { cachedProperties, forecastServer, loadPairing } from '../lib/forecastServer';
import { formatCoord } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { iconFor, spotSummary, type Waypoint } from '../lib/markups';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { copyText } from '../lib/platform/share';
import { settings } from '../lib/settings';
import { adjustChanged, adjustValid, saveAdjust, serverNote, spotAdjust } from '../lib/spotAdjust';
import { camerasWithPlace, linkState } from '../lib/spotLink';
import FacingEditor from './FacingEditor.vue';
import UiButton from './ui/UiButton.vue';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ spot: Waypoint }>();
const emit = defineEmits<{ close: []; measure: []; adjust: []; saved: [] }>();
const router = useIonRouter();

const ic = computed(() => iconFor(props.spot.icon));
const sub = computed(() => [spotSummary(props.spot), facingSummary(props.spot.icon, props.spot.facing, props.spot.fov)].filter(Boolean).join(' · '));
const coords = computed(() => formatCoord(props.spot.lon, props.spot.lat, settings.coordFormat));
/** Admin key only, a Trail Camera spot linked to a camera on the paired server. */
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
async function copy() {
  const line = coordLines(props.spot.lon, props.spot.lat, settings.coordFormat).text.split('\n')[0];
  await copyText(line);
  await toast(`Copied ${line}`);
}
const share = () => shareSpot(props.spot);
// the map can be the first page opened: load the pairing here too, or a linked camera's card lacks Forecast
onMounted(() => {
  if (!forecastServer.loaded && !forecastServer.pairing) void loadPairing();
});
const forecast = () => router.push(`/forecast?${new URLSearchParams({ camera: forecastCamera.value! })}`);
const edit = () => router.push(`/spot/${props.spot.id}`);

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
async function saveQuick() {
  const linkedAsAdmin = forecastServer.pairing?.role === 'admin' && linkState(props.spot, forecastServer.pairing) === 'linked';
  const r = await saveAdjust();
  if (!r) return;
  emit('saved');
  if (!linkedAsAdmin) return;
  // the server's copy as it last sent it (kept on the phone): no request is made here
  const cam = camerasWithPlace(await cachedProperties().catch(() => null)).find((c) => c.camera === r.saved.serverCamera);
  note.value = serverNote(true, r.saved, r.was, cam);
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
      <div style="flex: 1; min-width: 0">
        <template v-if="!adjusting">
          <div class="title">{{ spot.name }}</div>
          <div class="sub">{{ sub }}</div>
          <div class="sub coords">{{ coords }}</div>
          <!-- quick edit (name, facing, field of view) right here -->
          <button class="adjust" data-test="spot-adjust" aria-label="Adjust name and direction" @click="startAdjust">
            <MdiIcon name="pencil-outline" :size="18" />Adjust
          </button>
        </template>
        <template v-else>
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
          <p v-if="!nameOk" class="err" data-test="quick-name-err">Give the spot a name.</p>
          <p v-else-if="linkedRename" class="hint" data-test="quick-name-hint">Renames the spot on this phone; your server's camera keeps its name.</p>
        </template>
      </div>
      <button v-if="!adjusting" class="icon-btn close" aria-label="Close spot" data-test="spot-close" @click="emit('close')"><MdiIcon name="close" /></button>
    </div>
    <template v-if="adjusting">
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
      <div class="adjust-acts">
        <UiButton style="flex: 1" title="Cancel" kind="secondary" data-test="quick-cancel" @click="spotAdjust.cancel()" />
        <UiButton style="flex: 1" title="Save" icon="check" data-test="quick-save" :disabled="!changed || !nameOk" @click="saveQuick" />
      </div>
    </template>
    <div v-else class="spot-acts">
      <button class="act" data-test="spot-nav" @click="navigate"><MdiIcon name="navigation-variant" :size="22" />Navigate</button>
      <button class="act" data-test="spot-copy" @click="copy"><MdiIcon name="content-copy" :size="22" />Copy</button>
      <button class="act" data-test="spot-share" @click="share"><MdiIcon name="share-variant-outline" :size="22" />Share</button>
      <button class="act" data-test="spot-measure" @click="emit('measure')"><MdiIcon name="ruler" :size="22" />Measure</button>
      <button v-if="forecastCamera" class="act" data-test="spot-forecast" @click="forecast"><MdiIcon name="paw" :size="22" />Forecast</button>
      <button class="act" aria-label="Edit spot" data-test="spot-edit" @click="edit"><MdiIcon name="pencil-outline" :size="22" />Edit</button>
    </div>
    <p v-if="note && !adjusting" class="note" data-test="quick-note">{{ note }}</p>
  </div>
</template>

<style scoped>
.spot-card {
  flex-direction: column;
  gap: 0;
  padding: 14px 10px 8px 14px;
  /* never taller than the room between the map buttons and the toolbar (MapPage sets it); the panel scrolls */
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
  padding: 0 12px;
  margin: 6px 0 -2px;
  border: 1.5px solid var(--ch-brand);
  border-radius: 20px;
  background: none;
  color: var(--ch-brand);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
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
.note {
  margin: 6px 4px 2px 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.head {
  display: flex;
  gap: 12px;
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
  color: var(--ch-brand);
  font-weight: 600;
  font-size: 12px;
  font-family: inherit;
}
.act:active {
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
