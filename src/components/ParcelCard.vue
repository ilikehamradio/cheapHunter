<script setup lang="ts">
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

const props = defineProps<{ featureKey: string }>();
defineEmits<{ close: [] }>();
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
</script>

<template>
  <div v-if="f" class="map-card">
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
      <div class="card-actions">
        <button class="card-act" @click="router.push(`/parcel/${encodeURIComponent(f.key)}`)">
          <MdiIcon name="information-outline" :size="18" />Details
        </button>
      </div>
    </div>
    <button class="icon-btn" aria-label="Close" @click="$emit('close')"><MdiIcon name="close" /></button>
  </div>
</template>

<style scoped>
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
