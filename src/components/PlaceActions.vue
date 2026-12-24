<script setup lang="ts">
/**
 * The popular actions of a place on the map, in one row (icon over label): Navigate, Mark spot, Measure, Save offline
 * and Details. Shared by the land card (ParcelCard.vue: a tap on land) and the search-pin card (SearchPinCard.vue:
 * a searched place or a dropped pin). Each starts at `point`; Save offline frames `frame` in the offline-area picker.
 * `name` is what the place is called in them (for land: lib/landCard.ts landName, never who owns it).
 */
import { useIonRouter } from '@ionic/vue';
import MdiIcon from './ui/MdiIcon.vue';
import { choose } from '../composables/dialogs';
import { openInMapApp } from '../composables/mapApp';
import { mapBus, type FlyTarget } from '../lib/mapBus';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';

const props = defineProps<{
  /** The place's name in the navigation banner. */
  name: string;
  /** Where Navigate goes and Mark spot and Measure start. */
  point: [number, number];
  /** The navigation target's id (`land:<key>`, `pin:…`). */
  navId: string;
  /** What Save offline frames. */
  frame: Omit<FlyTarget, 'ts'>;
  /** The land record's key for Details (none: no Details button). */
  detailsKey?: string | null;
  /** A name for the new spot (Mark spot), else the default "Pin <date>". */
  spotName?: string;
}>();
const emit = defineEmits<{ measure: [c: [number, number]]; marked: [] }>();
const router = useIonRouter();

async function navigate() {
  const mode = await choose<TravelMode>(
    `Navigate to ${props.name}`,
    (Object.keys(TRAVEL_MODES) as TravelMode[]).map((k) => ({ text: TRAVEL_MODES[k].label, value: k })),
  );
  if (!mode) return;
  const target = { id: props.navId, name: props.name, coord: props.point, mode };
  mapBus.select(null);
  mapBus.setNavTarget(target);
  if (mode === 'truck') void openInMapApp(target);
}
/** A new spot at the point: nothing is saved until Save on the spot page. */
function markSpot() {
  const [lon, lat] = props.point;
  emit('marked');
  router.push({ path: '/spot/new', query: { lon: lon.toFixed(7), lat: lat.toFixed(7), ...(props.spotName ? { name: props.spotName } : {}) } });
}
/** The offline-area picker, framed on the place (its panel names and starts the download). */
function saveOffline() {
  mapBus.select(null);
  mapBus.flyTo(props.frame);
  mapBus.setMode('selectArea');
}
</script>

<template>
  <div class="place-acts">
    <button class="act" data-test="land-nav" @click="navigate"><MdiIcon name="navigation-variant" :size="22" />Navigate</button>
    <button class="act" data-test="land-mark" @click="markSpot"><MdiIcon name="map-marker-plus-outline" :size="22" />Mark spot</button>
    <button class="act" data-test="land-measure" @click="emit('measure', point)"><MdiIcon name="ruler" :size="22" />Measure</button>
    <button class="act" data-test="land-offline" @click="saveOffline"><MdiIcon name="cloud-download-outline" :size="22" />Save offline</button>
    <button v-if="detailsKey" class="act" data-test="land-details" @click="router.push(`/parcel/${encodeURIComponent(detailsKey)}`)">
      <MdiIcon name="information-outline" :size="22" />Details
    </button>
  </div>
</template>

<style scoped>
.place-acts {
  flex-shrink: 0;
  display: flex;
  gap: 2px;
}
/* icon over label sharing the width; a long label (Save offline) wraps to two lines on a 320 px phone */
.act {
  flex: 1 1 0;
  min-width: 0;
  min-height: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 6px 2px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--ch-brand-ink);
  font-weight: 600;
  font-size: 12px;
  line-height: 1.2;
  text-align: center;
  font-family: inherit;
}
.act:active {
  background: var(--ch-line);
}
</style>
