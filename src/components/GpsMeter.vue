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

defineProps<{ embedded?: boolean }>();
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
// Accuracy and fix age are available on every platform. The bars estimate quality, not satellite count.
const bars = computed(() => {
  const a = q.value.accuracyM;
  if (a === null) return 0;
  if (q.value.level === 'good') return a <= 5 ? 5 : 4;
  if (q.value.level === 'fair') return a <= 20 ? 3 : 2;
  return 1;
});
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
    :class="[q.level, { embedded }]"
    :title="text"
    :aria-label="`${text}. Open GPS details`"
    data-test="gps-meter"
    @click.stop="openGpsPage"
  >
    <span class="bars" aria-hidden="true">
      <i v-for="i in 5" :key="i" :class="{ lit: i <= bars }" :style="{ height: (3 + i * 3) + 'px' }" />
    </span>
    <span v-if="!embedded"><b>{{ parts[0] }}</b><span v-if="parts[1]" class="within">{{ parts[1] }}</span></span>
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
  height: 18px;
}
.bars i {
  width: 4px;
  border-radius: 1px;
  background: rgba(255, 255, 255, 0.3);
}
.gps.embedded {
  flex: none;
  width: 46px;
  padding: 0;
  justify-content: center;
  background: transparent;
  border-right: 1px solid #ffffff47;
  border-radius: 10px 0 0 10px;
}
.good .lit { background: #82f59b; }
.fair .lit { background: #ffda62; }
.poor .lit { background: #ff897e; }
.none .bars, .off .bars { position: relative; }
.none .bars::after, .off .bars::after {
  content: '';
  position: absolute;
  width: 100%;
  height: 2px;
  top: 50%;
  transform: rotate(-32deg);
  background: #ff897e;
}
.none,
.off {
  color: #ffcdd2;
}
</style>
