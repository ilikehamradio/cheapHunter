<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { featuresAtPoint, type FeatureRow } from '../lib/db';
import { formatAcres, formatCoord } from '../lib/geo';
import { landAtPoint, PUBLIC_LAND_CHECK, type ParcelLand } from '../lib/parcelLand';
import { mapBus, type SearchPin } from '../lib/mapBus';
import { copyText } from '../lib/platform/share';
import { ACCESS_LABELS, LAND_LABELS } from '../lib/publicLand';
import { settings } from '../lib/settings';
import { aroundBbox } from '../lib/landCard';
import PlaceActions from './PlaceActions.vue';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ pin: SearchPin }>();
const emit = defineEmits<{ close: []; land: [key: string | null]; measure: [c: [number, number]] }>();
const copied = ref(false);

/**
 * Land record under the pin. Re-checks whenever stored land data changes, because
 * a freshly searched area's parcels usually arrive a few seconds after the pin.
 * undefined = still checking, null = nothing stored here (yet).
 */
const land = ref<FeatureRow | null | undefined>(undefined);
/** For a parcel: "Public land" if public-land data contains the pin, else "Tax parcel". */
const parcelKind = ref<ParcelLand | null>(null);
let seq = 0;
watch(
  () => [props.pin, mapBus.dataVersion] as const,
  async ([pin], old) => {
    if (!old || old[0] !== pin) {
      land.value = undefined;
      copied.value = false;
    }
    const s = ++seq;
    const rows = await featuresAtPoint(pin.coord[0], pin.coord[1]).catch(() => []);
    if (s !== seq) return;
    land.value = rows[0] ?? null;
    parcelKind.value = land.value?.kind === 'parcel' ? landAtPoint(pin.coord, rows) : null;
    emit('land', land.value?.key ?? null);
  },
  { immediate: true },
);

const coords = computed(() => formatCoord(props.pin.coord[0], props.pin.coord[1], settings.coordFormat));
const label = computed(() => (props.pin.label === formatCoord(props.pin.coord[0], props.pin.coord[1], 'dd') ? 'Dropped pin' : props.pin.label));

/** A name for a spot marked here: the place searched for; generic labels get the default "Pin <date>" name. */
const spotName = computed(() => (label.value === 'Dropped pin' || label.value === 'Your location' ? undefined : label.value));
/** Save offline frames about 3 km across around the pin. */
const frame = computed(() => ({ bbox: aroundBbox(props.pin.coord, 1.5) }));
async function copy() {
  await copyText(coords.value);
  copied.value = true;
}
</script>

<template>
  <!-- like the land card: the place and its land on top (they scroll on a short phone), the action row below; .stop on
       every pointer event, so a tap on the card never reaches the map -->
  <div
    class="map-card pin-card"
    role="region"
    :aria-label="`Search pin: ${label}`"
    data-test="pin-card"
    @click.stop
    @dblclick.stop
    @pointerdown.stop
    @mousedown.stop
    @touchstart.stop
    @touchend.stop
    @contextmenu.stop.prevent
  >
    <div class="pin-top">
      <MdiIcon name="map-marker" :size="26" color="#d32f2f" />
      <div style="flex: 1; min-width: 0">
        <div class="title">{{ label }}</div>
        <div class="sub coords">
          {{ coords }}
          <button class="copy" :aria-label="copied ? 'Copied' : 'Copy the coordinates'" data-test="pin-copy" @click="copy">
            <MdiIcon :name="copied ? 'check' : 'content-copy'" :size="16" />{{ copied ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <div v-if="land === undefined" class="checking">Looking up the land here…</div>
        <div v-else-if="land === null" class="none">
          No land record here yet. Property lines load in covered states when you have signal, or from an offline map you download (More → Offline maps).
        </div>
        <div v-else class="land">
          <template v-if="land.kind === 'public'">
            <div class="lk">{{ LAND_LABELS[land.cls ?? 'other'] ?? 'Public land' }}{{ land.acres ? ` · ${formatAcres(land.acres)}` : '' }}</div>
            <div class="lo">{{ land.unit_name || land.owner }}</div>
            <div v-if="land.access" class="ls">{{ ACCESS_LABELS[land.access] ?? land.access }}</div>
          </template>
          <template v-else>
            <div class="lk">{{ parcelKind?.kicker ?? 'Tax parcel' }}{{ land.acres ? ` · ${formatAcres(land.acres)}` : '' }}</div>
            <div class="lo selectable">{{ land.parcel_no ? `Parcel ${land.parcel_no}` : 'Property lines' }}</div>
            <div v-if="land.county" class="ls">{{ land.county }}</div>
            <div v-if="parcelKind?.public" class="ls" data-test="public-land">On public land: {{ parcelKind.name }}. {{ PUBLIC_LAND_CHECK }}</div>
          </template>
        </div>
      </div>
      <button class="icon-btn" aria-label="Remove pin" data-test="pin-close" @click="emit('close')"><MdiIcon name="close" /></button>
    </div>
    <!-- the same action row as the land card (PlaceActions): they start at the pin; Details when it's on land -->
    <PlaceActions
      :name="label"
      :point="pin.coord"
      :nav-id="`pin:${pin.coord[0].toFixed(6)},${pin.coord[1].toFixed(6)}`"
      :frame="frame"
      :details-key="land?.key ?? null"
      :spot-name="spotName"
      @measure="emit('measure', $event)"
      @marked="emit('close')"
    />
  </div>
</template>

<style scoped>
.pin-card {
  flex-direction: column;
  gap: 4px;
  padding-right: 8px;
  max-height: var(--card-room, 70vh);
  box-sizing: border-box;
}
.pin-top {
  display: flex;
  gap: 12px;
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.copy {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 6px;
  padding: 2px 8px;
  min-height: 28px;
  border: 1px solid var(--ch-line);
  border-radius: 14px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  vertical-align: middle;
}
.coords {
  font-variant-numeric: tabular-nums;
  user-select: text;
}
.checking {
  font-size: 13px;
  color: var(--ch-sub);
  margin-top: 8px;
  font-style: italic;
}
.none {
  font-size: 12px;
  color: var(--ch-sub);
  margin-top: 8px;
  line-height: 1.42;
}
.land {
  margin-top: 8px;
  padding-left: 10px;
  border-left: 4px solid #ff6f00;
}
.lk {
  font-size: 11px;
  color: var(--ch-sub);
  font-weight: 700;
  text-transform: uppercase;
}
.lo {
  font-size: 16px;
  font-weight: 700;
  margin-top: 1px;
}
.ls {
  font-size: 13px;
  color: var(--ch-sub);
  margin-top: 2px;
}
.selectable {
  user-select: text;
}
</style>
