<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { featuresAtPoint, type FeatureRow } from '../lib/db';
import { formatCoord } from '../lib/geo';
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
  router.push({ path: '/waypoint/new', query: { lon: props.pin.coord[0].toFixed(7), lat: props.pin.coord[1].toFixed(7), ...(name ? { name } : {}) } });
}
async function copy() {
  await copyText(coords.value);
  copied.value = true;
}
const open = (key: string, contact = false) => router.push(`/parcel/${encodeURIComponent(key)}${contact ? '?focus=contact' : ''}`);
</script>

<template>
  <div class="map-card">
    <MdiIcon name="map-marker" :size="26" color="#d32f2f" />
    <div style="flex: 1; min-width: 0">
      <div class="title">{{ label }}</div>
      <div class="sub coords">{{ coords }}</div>
      <div v-if="land === undefined" class="checking">Looking up who owns this land…</div>
      <div v-else-if="land === null" class="none">
        No land record here yet. Property lines load in covered states when you have signal, or from a downloaded Offline area.
      </div>
      <div v-else class="land">
        <template v-if="land.kind === 'public'">
          <div class="lk">{{ LAND_LABELS[land.cls ?? 'other'] ?? 'Public land' }}{{ land.acres ? ` · ${land.acres.toFixed(0)} ac` : '' }}</div>
          <div class="lo">{{ land.unit_name || land.owner }}</div>
          <div v-if="land.access" class="ls">{{ ACCESS_LABELS[land.access] ?? land.access }}</div>
        </template>
        <template v-else>
          <div class="lk">Private land{{ land.acres ? ` · ${land.acres.toFixed(1)} ac` : '' }}</div>
          <div class="lo selectable">{{ land.owner || 'Owner not listed' }}</div>
          <div v-if="land.mail" class="ls selectable">Mail: {{ land.mail }}</div>
        </template>
      </div>
      <div class="card-actions">
        <button v-if="land && land.kind === 'parcel' && land.owner" class="card-act" @click="open(land.key, true)">
          <MdiIcon name="account-search-outline" :size="18" />Find contact
        </button>
        <button v-if="land" class="card-act" @click="open(land.key)"><MdiIcon name="information-outline" :size="18" />Details</button>
        <button class="card-act" @click="save"><MdiIcon name="map-marker-plus-outline" :size="18" />Save waypoint</button>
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
