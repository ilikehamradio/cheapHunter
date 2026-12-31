<script setup lang="ts">
/**
 * GPS confidence pill: "GPS good · within 26 ft", from the accuracy and age of the last fix (src/lib/gpsQuality.ts).
 * Reads the shared location only; it never turns the GPS on, and shows only while something else has it on.
 * Tap to open the GPS page (src/views/GpsPage.vue), which shows the fix live; nothing pops up over the map.
 */
import { Capacitor } from '@capacitor/core';
import { useIonRouter } from '@ionic/vue';
import { computed, onScopeDispose, ref } from 'vue';
import { peekMyLocation } from '../composables/useMyLocation';
import { formatDistance } from '../lib/geo';
import { gpsPillText, gpsQuality, STALE_MS, STALE_WEB_MS } from '../lib/gpsQuality';
import { settings } from '../lib/settings';

defineProps<{ compact?: boolean }>();
const router = useIonRouter();
const { location, status, watching } = peekMyLocation();
const now = ref(Date.now());
// the app asks Android for a fix every second; a browser may send one only when you move
const staleMs = Capacitor.isNativePlatform() ? STALE_MS : STALE_WEB_MS;
// a light tick so "No fix" shows when fixes stop coming (nothing runs while the app is hidden)
const timer = setInterval(() => {
  if (!document.hidden) now.value = Date.now();
}, 2000);
onScopeDispose(() => clearInterval(timer));

const q = computed(() =>
  gpsQuality({ accuracy: location.value?.accuracy ?? null, timestamp: location.value?.timestamp ?? null, denied: status.value === 'denied' }, now.value, staleMs),
);
const shown = computed(() => watching.value || status.value === 'denied');
const text = computed(() => gpsPillText(q.value, (m) => formatDistance(m, settings.units)));
/** "GPS good" in bold, then " · within 16 ft" in lighter type. */
const parts = computed(() => {
  const i = text.value.indexOf(' · ');
  return i < 0 ? [text.value, ''] : [text.value.slice(0, i), text.value.slice(i)];
});

// .stop: the tap is the pill's alone, so nothing under it (a parcel, a spot) is picked on the way
const openGpsPage = () => router.push('/gps');
</script>

<template>
  <button
    v-if="shown"
    class="gps"
    :class="q.level"
    :aria-label="`${text}. Open GPS details`"
    data-test="gps-meter"
    @click.stop="openGpsPage"
  >
    <span class="bars" aria-hidden="true"><i /><i /><i /></span>
    <span v-if="compact"><b>{{ parts[0] }}</b><br />{{ q.accuracyM == null ? '' : '±' + formatDistance(q.accuracyM, settings.units) }}</span>
    <span v-else><b>{{ parts[0] }}</b><span v-if="parts[1]" class="within">{{ parts[1] }}</span></span>
  </button>
</template>

<style scoped>
.gps {
  display: flex;
  gap: 6px;
  align-items: center;
  border: 0;
  border-radius: 10px;
  min-height: 44px;
  padding: 7px 10px;
  background: var(--ch-dark);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  font-variant-numeric: tabular-nums;
  text-align: left;
  max-width: 100%;
  overflow-wrap: anywhere;
}
/* "GPS weak" stays whole; a long "within …, wait a moment" breaks where the pill's room runs out */
b {
  font-weight: 700;
  white-space: nowrap;
}
.within {
  font-weight: 500;
}
.bars {
  display: flex;
  flex: none;
  align-items: flex-end;
  gap: 2px;
  height: 13px;
}
.bars i {
  width: 4px;
  border-radius: 1px;
  background: rgba(255, 255, 255, 0.3);
}
.bars i:nth-child(1) { height: 5px; }
.bars i:nth-child(2) { height: 9px; }
.bars i:nth-child(3) { height: 13px; }
.good .bars i { background: #66bb6a; }
.fair .bars i:nth-child(-n + 2) { background: #ffca28; }
.poor .bars i:nth-child(1) { background: #ef5350; }
.none,
.off {
  color: #ffcdd2;
}
</style>
