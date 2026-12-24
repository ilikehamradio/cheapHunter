<script setup lang="ts">
/**
 * The land card on the map (a tap on land): what the land is, and what to do there. Navigate, Mark spot (at the tapped
 * point), Measure (from the tapped point), Save offline (frames the whole piece for an offline download) and Details.
 * A tax parcel shows lines, size, parcel ID and county only: never who owns it (owner info only through the official
 * record link, OfficialRecordButton). Taps stay on the card: none reach the map below.
 */
import { ref, watch } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { getFeature, publicLandInBbox, type FeatureRow } from '../lib/db';
import { allSources } from '../lib/landData';
import { loadParcelLand, PUBLIC_LAND_CHECK, type ParcelLand } from '../lib/parcelLand';
import { ACCESS_LABELS, LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import type { DataSource } from '../lib/sources';
import OfficialRecordButton from './OfficialRecordButton.vue';
import MdiIcon from './ui/MdiIcon.vue';
import { formatAcres } from '../lib/geo';
import { choose } from '../composables/dialogs';
import { openInMapApp } from '../composables/mapApp';
import { landBbox, landName, landPoint } from '../lib/landCard';
import { mapBus } from '../lib/mapBus';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';

const props = defineProps<{ featureKey: string; /** Where the land was tapped. */ at?: [number, number] | null }>();
const emit = defineEmits<{ close: []; measure: [c: [number, number]] }>();
const router = useIonRouter();
const f = ref<FeatureRow | null>(null);
const src = ref<DataSource | null>(null);
/** "Tax parcel", or "Public land" when the public-land data covers it (see lib/parcelLand). */
const land = ref<ParcelLand | null>(null);
watch(
  () => props.featureKey,
  async (k) => {
    const row = await getFeature(k);
    src.value = row?.kind === 'parcel' ? ((await allSources()).find((s) => s.id === row.source_id) ?? null) : null;
    land.value = null;
    f.value = row;
    if (row?.kind === 'parcel') {
      const l = await loadParcelLand(row, publicLandInBbox);
      if (f.value?.key === row.key) land.value = l;
    }
  },
  { immediate: true },
);
/** Parcels show lines, size, parcel ID and county only: never who owns them. */
const parcelTitle = (f: FeatureRow) => (f.parcel_no ? `Parcel ${f.parcel_no}` : 'Property lines');

// ---------- actions: they start where the land was tapped ----------
const point = (row: FeatureRow) => landPoint(row, props.at, mapBus.center);
async function navigate(row: FeatureRow) {
  const name = landName(row);
  const mode = await choose<TravelMode>(
    `Navigate to ${name}`,
    (Object.keys(TRAVEL_MODES) as TravelMode[]).map((k) => ({ text: TRAVEL_MODES[k].label, value: k })),
  );
  if (!mode) return;
  const target = { id: `land:${row.key}`, name, coord: point(row), mode };
  mapBus.select(null);
  mapBus.setNavTarget(target);
  if (mode === 'truck') void openInMapApp(target);
}
/** A new spot at the tapped point: nothing is saved until Save on the spot page. */
function markSpot(row: FeatureRow) {
  const [lon, lat] = point(row);
  router.push({ path: '/spot/new', query: { lon: lon.toFixed(7), lat: lat.toFixed(7) } });
}
const measure = (row: FeatureRow) => emit('measure', point(row));
/** The offline-area picker, framed on the whole piece of land (its panel names and starts the download). */
function saveOffline(row: FeatureRow) {
  mapBus.select(null);
  mapBus.flyTo({ bbox: landBbox(row) });
  mapBus.setMode('selectArea');
}
</script>

<template>
  <!-- .stop on every pointer event: a tap on the card never reaches the map -->
  <div
    v-if="f"
    class="map-card land-card"
    role="region"
    :aria-label="`Land: ${f.kind === 'public' ? f.unit_name || f.owner : parcelTitle(f)}`"
    data-test="land-card"
    @click.stop
    @dblclick.stop
    @pointerdown.stop
    @mousedown.stop
    @touchstart.stop
    @touchend.stop
    @contextmenu.stop.prevent
  >
    <!-- the land's name and details scroll on a short phone; ✕ and the action row stay in sight -->
    <div class="land-top">
      <div class="swatch" :style="{ background: LAND_COLORS[(land?.public ?? f).cls ?? 'other'] ?? LAND_COLORS.other }" />
      <div style="flex: 1; min-width: 0">
        <div class="kicker">
          {{ f.kind === 'public' ? LAND_LABELS[f.cls ?? 'other'] : land?.kicker ?? 'Tax parcel' }}{{ f.acres ? ` · ${formatAcres(f.acres)}` : '' }}
        </div>
        <div class="title">{{ f.kind === 'public' ? f.unit_name || f.owner : parcelTitle(f) }}</div>
        <div v-if="f.kind === 'public'" class="sub">{{ f.owner }}{{ f.access ? ` · ${ACCESS_LABELS[f.access] ?? f.access}` : '' }}</div>
        <div v-else-if="f.county" class="sub">{{ f.county }}</div>
        <div v-if="f.kind === 'parcel' && land?.public" class="sub" data-test="public-land">
          On public land: {{ land.name }}<br /><span class="check">{{ PUBLIC_LAND_CHECK }}</span>
        </div>
        <div v-if="f.kind === 'parcel'" style="margin-top: 8px">
          <OfficialRecordButton :f="f" :src="src" />
        </div>
      </div>
      <button class="icon-btn" aria-label="Close" data-test="land-close" @click="$emit('close')"><MdiIcon name="close" /></button>
    </div>
    <!-- the popular actions in one row, icon over label (like the spot card), across the whole card -->
    <div class="land-acts">
      <button class="act" data-test="land-nav" @click="navigate(f)"><MdiIcon name="navigation-variant" :size="22" />Navigate</button>
      <button class="act" data-test="land-mark" @click="markSpot(f)"><MdiIcon name="map-marker-plus-outline" :size="22" />Mark spot</button>
      <button class="act" data-test="land-measure" @click="measure(f)"><MdiIcon name="ruler" :size="22" />Measure</button>
      <button class="act" data-test="land-offline" @click="saveOffline(f)"><MdiIcon name="cloud-download-outline" :size="22" />Save offline</button>
      <button class="act" data-test="land-details" @click="router.push(`/parcel/${encodeURIComponent(f.key)}`)">
        <MdiIcon name="information-outline" :size="22" />Details
      </button>
    </div>
  </div>
</template>

<style scoped>
/* the swatch, the text and ✕ on top; the action row below them, across the whole card. Never taller than the room
   MapPage leaves under the map buttons (--card-room): the top part scrolls, the actions stay */
.land-card {
  flex-direction: column;
  gap: 4px;
  padding-right: 8px;
  max-height: var(--card-room, 70vh);
  box-sizing: border-box;
}
.land-top {
  display: flex;
  gap: 12px;
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.land-acts {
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
.check {
  font-size: 12px;
  opacity: 0.85;
}
.swatch {
  width: 6px;
  border-radius: 3px;
  flex-shrink: 0;
}
</style>
