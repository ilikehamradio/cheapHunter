<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { featuresAtPoint, type FeatureRow } from '../lib/db';
import { formatAcres, formatCoord } from '../lib/geo';
import { landAtPoint, PUBLIC_LAND_CHECK, type ParcelLand } from '../lib/parcelLand';
import { mapBus, type SearchPin } from '../lib/mapBus';
import { copyText } from '../lib/platform/share';
import { ACCESS_LABELS, LAND_LABELS } from '../lib/publicLand';
import { settings } from '../lib/settings';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ pin: SearchPin }>();
const emit = defineEmits<{ close: []; land: [key: string | null] }>();
const router = useIonRouter();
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

function save() {
  // opens an unsaved waypoint; generic labels get the default "Pin <date>" name, which follows the type
  const l = label.value;
  const name = l === 'Dropped pin' || l === 'Your location' ? undefined : l;
  emit('close');
  router.push({ path: '/spot/new', query: { lon: props.pin.coord[0].toFixed(7), lat: props.pin.coord[1].toFixed(7), ...(name ? { name } : {}) } });
}
async function copy() {
  await copyText(coords.value);
  copied.value = true;
}
const open = (key: string) => router.push(`/parcel/${encodeURIComponent(key)}`);
</script>

<template>
  <div class="map-card">
    <MdiIcon name="map-marker" :size="26" color="#d32f2f" />
    <div style="flex: 1; min-width: 0">
      <div class="title">{{ label }}</div>
      <div class="sub coords">{{ coords }}</div>
      <div v-if="land === undefined" class="checking">Looking up the land here…</div>
      <div v-else-if="land === null" class="none">
        No land record here yet. Property lines load in covered states when you have signal, or from an offline map you download (Settings → Offline maps).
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
      <div class="card-actions">
        <button v-if="land" class="card-act" @click="open(land.key)"><MdiIcon name="information-outline" :size="18" />Details</button>
        <button class="card-act" @click="save"><MdiIcon name="map-marker-plus-outline" :size="18" />Save spot</button>
        <button class="card-act" @click="copy"><MdiIcon :name="copied ? 'check' : 'content-copy'" :size="18" />{{ copied ? 'Copied' : 'Copy' }}</button>
      </div>
    </div>
    <button class="icon-btn" aria-label="Remove pin" @click="emit('close')"><MdiIcon name="close" /></button>
  </div>
</template>

<style scoped>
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
  line-height: 17px;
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
