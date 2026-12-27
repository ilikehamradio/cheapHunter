<script setup lang="ts">
/**
 * GPS details, opened from the GPS pill (src/components/GpsMeter.vue): how good the fix is right now, updated live
 * while the page is open. Keeps the GPS on only while the page is on show (src/composables/liveGps.ts), and never
 * stops a watch the map or a track has running. Everything stays on the phone: nothing is saved or sent.
 */
import { Capacitor } from '@capacitor/core';
import { computed, onScopeDispose, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiSection from '../components/ui/UiSection.vue';
import { useLiveGps } from '../composables/liveGps';
import { HISTORY_MS, peekMyLocation, retryLocation } from '../composables/useMyLocation';
import { degToCardinal, formatCoord, formatDistance } from '../lib/geo';
import { COVER_TIPS, FAIR_M, formatAge, formatAltitude, formatSpeed, GOOD_M, gpsQuality, known, STALE_MS, STALE_WEB_MS } from '../lib/gpsQuality';
import { copyText } from '../lib/platform/share';
import { settings } from '../lib/settings';

useLiveGps();
const { location, status, history } = peekMyLocation();
const staleMs = Capacitor.isNativePlatform() ? STALE_MS : STALE_WEB_MS;

// "updated 2 s ago" counts up between fixes (nothing runs while the app is hidden)
const now = ref(Date.now());
const timer = setInterval(() => {
  if (!document.hidden) now.value = Date.now();
}, 1000);
onScopeDispose(() => clearInterval(timer));

const q = computed(() =>
  gpsQuality({ accuracy: location.value?.accuracy ?? null, timestamp: location.value?.timestamp ?? null, denied: status.value === 'denied' }, now.value, staleMs),
);
const NA = 'not available';
const accuracyText = computed(() => (q.value.accuracyM === null ? '' : `±${formatDistance(q.value.accuracyM, settings.units)}`));
const ageText = computed(() => {
  if (q.value.ageMs !== null) return `Updated ${formatAge(q.value.ageMs)}`;
  if (status.value === 'denied') return 'Location is off for Cheap Hunter';
  return 'Waiting for the first fix';
});
const tip = computed(() =>
  q.value.level === 'off' ? 'Location is off for Cheap Hunter. Tap Allow location, or turn it on for Cheap Hunter in your phone’s settings.' : q.value.tip,
);
const coordText = computed(() => {
  const l = location.value;
  return l ? formatCoord(l.coord[0], l.coord[1], settings.coordFormat) : null;
});
const altitude = computed(() => {
  const a = known(location.value?.altitude);
  return a === null ? NA : formatAltitude(a, settings.units);
});
const altitudeAccuracy = computed(() => {
  const a = known(location.value?.altitudeAccuracy);
  return a === null ? NA : `±${formatAltitude(a, settings.units)}`;
});
const speed = computed(() => {
  const s = known(location.value?.speed);
  return s === null ? NA : formatSpeed(Math.max(0, s), settings.units);
});
const heading = computed(() => {
  const l = location.value;
  if (l?.course !== null && l?.course !== undefined) return `${Math.round(l.course)}° ${degToCardinal(l.course)}`;
  // phones give a heading only while you walk; standing still it's missing or meaningless
  return known(l?.heading) !== null ? 'only while you move' : NA;
});

// ---------- accuracy over the last few minutes (memory only) ----------
const W = 320;
const H = 90;
const samples = computed(() => history.value.filter((s) => s.t >= now.value - HISTORY_MS && s.t <= now.value + 5000));
const known_ = computed(() => samples.value.map((s) => s.accuracy).filter((a): a is number => known(a) !== null));
const yMax = computed(() => Math.max(40, Math.ceil(Math.min(Math.max(0, ...known_.value), 200) / 20) * 20));
const y = (m: number) => H - (Math.min(m, yMax.value) / yMax.value) * H;
const x = (t: number) => ((t - (now.value - HISTORY_MS)) / HISTORY_MS) * W;
/** The line, broken where a fix had no accuracy or fixes stopped for over 10 s. */
const path = computed(() => {
  let d = '';
  let prev: number | null = null;
  for (const s of samples.value) {
    const a = known(s.accuracy);
    if (a === null) {
      prev = null;
      continue;
    }
    d += `${prev === null || s.t - prev > 10_000 ? 'M' : 'L'}${x(s.t).toFixed(1)},${y(a).toFixed(1)} `;
    prev = s.t;
  }
  return d.trim();
});
const last = computed(() => {
  const s = [...samples.value].reverse().find((v) => known(v.accuracy) !== null);
  return s ? { cx: x(s.t), cy: y(s.accuracy!) } : null;
});
const summary = computed(() => {
  const a = known_.value;
  if (!a.length) return 'No fixes yet. The line fills in while this page or the map has the GPS on.';
  const u = settings.units;
  return `Last ${Math.round(HISTORY_MS / 60e3)} min: best ±${formatDistance(Math.min(...a), u)}, worst ±${formatDistance(Math.max(...a), u)}`;
});
const goodLabel = computed(() => `Good, ${formatDistance(GOOD_M, settings.units)}`);
const fairLabel = computed(() => `Fair, ${formatDistance(FAIR_M, settings.units)}`);

const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
async function copyCoords() {
  if (!coordText.value) return;
  await copyText(coordText.value);
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = false), 2000);
}
onScopeDispose(() => clearTimeout(copiedTimer));

const asking = ref(false);
async function allow() {
  asking.value = true;
  try {
    await retryLocation();
  } finally {
    asking.value = false;
  }
}
</script>

<template>
  <AppPage title="GPS">
    <div class="hero" :class="q.level" data-test="gps-hero">
      <div class="rating">
        <span class="bars" aria-hidden="true"><i /><i /><i /></span>
        <span class="label" data-test="gps-label">{{ q.label }}</span>
      </div>
      <div v-if="accuracyText" class="big" data-test="gps-accuracy">{{ accuracyText }}</div>
      <div class="age" data-test="gps-age">{{ ageText }}</div>
      <p class="tip" data-test="gps-tip">{{ tip }}</p>
      <UiButton v-if="status === 'denied'" title="Allow location" icon="crosshairs-gps" :loading="asking" data-test="gps-allow" @click="allow" />
    </div>

    <UiSection title="Your position">
      <div class="coords">
        <span class="coord-text" data-test="gps-coords">{{ coordText ?? NA }}</span>
        <UiButton v-if="coordText" :title="copied ? 'Copied' : 'Copy'" :icon="copied ? 'check' : 'content-copy'" kind="secondary" data-test="gps-copy" @click="copyCoords" />
      </div>
      <dl class="facts">
        <div>
          <dt>Altitude</dt>
          <dd data-test="gps-altitude">{{ altitude }}</dd>
        </div>
        <div>
          <dt>Altitude accuracy</dt>
          <dd data-test="gps-altitude-accuracy">{{ altitudeAccuracy }}</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd data-test="gps-speed">{{ speed }}</dd>
        </div>
        <div>
          <dt>Heading</dt>
          <dd data-test="gps-heading">{{ heading }}</dd>
        </div>
      </dl>
    </UiSection>

    <UiSection title="Accuracy, last 5 minutes">
      <div class="spark">
        <svg :viewBox="`-4 -6 ${W + 8} ${H + 12}`" role="img" :aria-label="summary" data-test="gps-spark">
          <line class="ref" x1="0" :x2="W" :y1="y(GOOD_M)" :y2="y(GOOD_M)" />
          <line class="ref" x1="0" :x2="W" :y1="y(FAIR_M)" :y2="y(FAIR_M)" />
          <text class="ref-text" x="2" :y="y(GOOD_M) - 3">{{ goodLabel }}</text>
          <text class="ref-text" x="2" :y="y(FAIR_M) - 3">{{ fairLabel }}</text>
          <line class="base" x1="0" :x2="W" :y1="H" :y2="H" />
          <path v-if="path" class="line" :d="path" data-test="gps-spark-line" />
          <circle v-if="last" class="dot" :cx="last.cx" :cy="last.cy" r="4" />
        </svg>
        <div class="spark-labels">
          <span>5 min ago</span>
          <span>Lower is better</span>
          <span>now</span>
        </div>
        <p class="sub" data-test="gps-summary">{{ summary }}</p>
      </div>
    </UiSection>

    <UiSection title="Getting a better fix under cover">
      <ul class="tips">
        <li v-for="t in COVER_TIPS" :key="t">{{ t }}</li>
      </ul>
    </UiSection>

    <p class="note">
      Phones don’t tell apps how many satellites they see, so this page shows the accuracy the phone reports for each fix. Your location stays on
      your phone: nothing here is saved or sent.
    </p>
  </AppPage>
</template>

<style scoped>
.hero {
  margin: 16px 16px 0;
  padding: 18px 16px;
  border-radius: 14px;
  background: var(--ch-dark);
  color: #fff;
  text-align: center;
}
.rating {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: center;
}
.label {
  font-size: 28px;
  font-weight: 800;
}
.big {
  margin-top: 4px;
  font-size: 48px;
  font-weight: 800;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.age {
  margin-top: 6px;
  font-size: 16px;
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
}
.tip {
  margin: 12px 0 0;
  font-size: 15px;
  line-height: 1.4;
}
.hero .ui-btn {
  margin-top: 12px;
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 28px;
}
.bars i {
  width: 8px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.3);
}
.bars i:nth-child(1) { height: 10px; }
.bars i:nth-child(2) { height: 19px; }
.bars i:nth-child(3) { height: 28px; }
.good .bars i { background: #66bb6a; }
.fair .bars i:nth-child(-n + 2) { background: #ffca28; }
.poor .bars i:nth-child(1) { background: #ef5350; }
.none .label,
.off .label {
  color: #ffcdd2;
}
.coords {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--ch-line);
}
.coord-text {
  font-size: 20px;
  font-weight: 700;
  color: var(--ch-ink);
  font-variant-numeric: tabular-nums;
  word-break: break-word;
}
/* two across; one across when the words need it (large text) */
.facts {
  display: flex;
  flex-wrap: wrap;
  margin: 0;
}
.facts div {
  flex: 1 0 50%;
  box-sizing: border-box;
  min-width: min-content;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ch-line);
}
.facts dt {
  font-size: 13px;
  color: var(--ch-sub);
}
.facts dd {
  margin: 2px 0 0;
  font-size: 18px;
  font-weight: 700;
  color: var(--ch-ink);
  font-variant-numeric: tabular-nums;
}
.spark {
  padding: 12px 16px;
}
.spark svg {
  width: 100%;
  height: auto;
  display: block;
}
.ref {
  stroke: var(--ch-sub);
  stroke-width: 1;
  stroke-dasharray: 3 4;
  opacity: 0.6;
}
.base {
  stroke: var(--ch-line);
  stroke-width: 1;
}
.line {
  fill: none;
  stroke: var(--ch-accent);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.dot {
  fill: var(--ch-accent);
  stroke: var(--ch-card);
  stroke-width: 2;
}
.ref-text {
  fill: var(--ch-sub);
  font-size: 11px;
  text-anchor: start;
}
.spark-labels {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 13px;
  color: var(--ch-sub);
}
.sub {
  margin: 4px 0 0;
  font-size: 15px;
  color: var(--ch-ink);
}
.tips {
  margin: 0;
  padding: 12px 16px 12px 34px;
  color: var(--ch-ink);
  font-size: 15px;
  line-height: 1.45;
}
.tips li + li {
  margin-top: 6px;
}
.note {
  margin: 16px 20px 0;
  font-size: 14px;
  line-height: 1.4;
  color: var(--ch-sub);
}
</style>
