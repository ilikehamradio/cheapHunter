<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue';
import { peekMyLocation } from '../composables/useMyLocation';
import { mapBus } from '../lib/mapBus';
import { settings } from '../lib/settings';
import { fmtTime, lightTransition, shootingDay } from '../lib/solunar';
import { DEFAULT_CENTER, weatherPlace, weatherPlaceLabel } from '../lib/weatherPlace';
import MapPanel from './MapPanel.vue';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ active: boolean; compact: boolean }>();
const open = ref(false);
const { location } = peekMyLocation();
const place = computed(() => weatherPlace(mapBus, settings.lastCenter, location.value?.coord));
const now = ref(new Date());
const days = computed(() => {
  const [lon, lat] = place.value.coord;
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && Number.isFinite(+now.value))) return null;
  if (!mapBus.bounds && place.value.at === 'map' && lon === DEFAULT_CENTER[0] && lat === DEFAULT_CENTER[1]) return null;
  const tomorrow = new Date(now.value);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const at = (date: Date) => shootingDay(date, lat, lon, settings.shootingOffsetMin);
  return { today: at(now.value), tomorrow: at(tomorrow) };
});
const today = computed(() => days.value?.today);
const next = computed(() => days.value && lightTransition(now.value, days.value.today, days.value.tomorrow));
const summary = computed(() => next.value
  ? `${next.value.label} ${fmtTime(next.value.time)} · ${next.value.remaining}`
  : 'Light unavailable');
let timer: ReturnType<typeof setTimeout>;
function refresh() {
  clearTimeout(timer);
  if (!props.active || document.hidden) return;
  now.value = new Date();
  const delta = next.value ? +next.value.time - +now.value : 60000;
  const midnight = new Date(now.value);
  midnight.setHours(24, 0, 0, 0);
  timer = setTimeout(refresh, Math.min(delta % 60000 || 60000, +midnight - +now.value || 60000) + 50);
}
watch(() => props.active, (active) => {
  if (!active) open.value = false;
  refresh();
}, { immediate: true });
document.addEventListener('visibilitychange', refresh);
onScopeDispose(() => {
  clearTimeout(timer);
  document.removeEventListener('visibilitychange', refresh);
});
</script>

<template>
  <button class="light" data-test="map-light" :aria-label="'Estimated hunting light. ' + summary" @click="open = true">
    <MdiIcon name="white-balance-sunny" :size="20" color="#ffce57" />
    <span class="light-label">Hunting light</span>
    <span v-if="!compact" class="transition">{{ summary }}</span>
  </button>
  <MapPanel v-model="open" title="Hunting light estimates">
    <template v-if="today?.available">
      <strong>{{ now.toLocaleDateString() }} · device time</strong>
      <p>Opens {{ fmtTime(today.legalStart) }} · Sunrise {{ fmtTime(today.sunrise) }}</p>
      <p>Closes {{ fmtTime(today.legalEnd) }} · Sunset {{ fmtTime(today.sunset) }}</p>
      <strong>{{ next?.nextDay ? 'Tomorrow · ' : '' }}{{ summary }}</strong>
      <p>{{ weatherPlaceLabel(place) }}</p>
    </template>
    <p v-else>Location or solar times unavailable.</p>
    <small>{{ settings.shootingOffsetMin }} min before sunrise and after sunset. Check your state’s regulations.</small>
  </MapPanel>
</template>

<style scoped>
.light {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 44px;
  max-width: 100%;
  flex-wrap: wrap;
  background: var(--ch-dark);
  color: white;
  padding: 6px 10px;
  border-radius: 12px;
  font-size: 13px; font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.light-label { font-weight: 700; }
.transition { font-weight: 500; }
</style>
