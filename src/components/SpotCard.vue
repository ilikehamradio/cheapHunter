<script setup lang="ts">
/**
 * The selected spot's card on the map (see composables/spotSelection.ts): its icon, name and type, and quick actions:
 * Navigate, Copy coordinates, Share (the usual share sheet, which never includes the forecast-camera link or server
 * data), Measure from here, Forecast (a Trail Camera spot linked to the paired server, admin key) and Edit. Only the
 * close button unselects the spot. Taps stay on the card: none reach the map below (which would open a parcel).
 */
import { computed } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { choose, toast } from '../composables/dialogs';
import { openInMapApp } from '../composables/mapApp';
import { shareSpot } from '../composables/shareSpot';
import { coordLines } from '../lib/coordPhoto';
import { facingSummary } from '../lib/facing';
import { forecastServer } from '../lib/forecastServer';
import { formatCoord } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { iconFor, spotSummary, type Waypoint } from '../lib/markups';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { copyText } from '../lib/platform/share';
import { settings } from '../lib/settings';
import { linkState } from '../lib/spotLink';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ spot: Waypoint }>();
const emit = defineEmits<{ close: []; measure: [] }>();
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
const forecast = () => router.push(`/forecast?${new URLSearchParams({ camera: forecastCamera.value! })}`);
const edit = () => router.push(`/spot/${props.spot.id}`);
</script>

<template>
  <!-- .stop on every pointer event: a tap on the card (buttons or the gaps between them) never reaches the map -->
  <div
    class="map-card spot-card"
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
        <div class="title">{{ spot.name }}</div>
        <div class="sub">{{ sub }}</div>
        <div class="sub coords">{{ coords }}</div>
      </div>
      <button class="icon-btn close" aria-label="Close spot" data-test="spot-close" @click="emit('close')"><MdiIcon name="close" /></button>
    </div>
    <div class="spot-acts">
      <button class="act" data-test="spot-nav" @click="navigate"><MdiIcon name="navigation-variant" :size="22" />Navigate</button>
      <button class="act" data-test="spot-copy" @click="copy"><MdiIcon name="content-copy" :size="22" />Copy</button>
      <button class="act" data-test="spot-share" @click="share"><MdiIcon name="share-variant-outline" :size="22" />Share</button>
      <button class="act" data-test="spot-measure" @click="emit('measure')"><MdiIcon name="ruler" :size="22" />Measure</button>
      <button v-if="forecastCamera" class="act" data-test="spot-forecast" @click="forecast"><MdiIcon name="paw" :size="22" />Forecast</button>
      <button class="act" aria-label="Edit spot" data-test="spot-edit" @click="edit"><MdiIcon name="pencil-outline" :size="22" />Edit</button>
    </div>
  </div>
</template>

<style scoped>
.spot-card {
  flex-direction: column;
  gap: 0;
  padding: 14px 10px 8px 14px;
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
