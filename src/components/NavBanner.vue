<script setup lang="ts">
import { computed, toRef } from 'vue';
import { useHeading } from '../composables/useMyLocation';
import { useNavTerrain } from '../composables/useNavTerrain';
import { formatElev } from '../lib/elevation';
import { formatDistance, formatYards } from '../lib/geo';
import { formatEta, navState, TRAVEL_MODES, turnHint, type NavTarget } from '../lib/navigation';
import { settings } from '../lib/settings';
import CompassRose from './CompassRose.vue';
import MdiIcon from './ui/MdiIcon.vue';

/** Live guidance: distance, bearing, turn arrow, terrain and ETA; "Arrived" near the target. */
/** `bearing`: the map's rotation; a compass shows in the card while it isn't north-up. */
const props = defineProps<{ me: [number, number] | null; target: NavTarget; bearing: number; showCompass: boolean }>();
defineEmits<{ stop: []; northUp: [] }>();
const heading = useHeading();
const mode = computed(() => TRAVEL_MODES[props.target.mode]);
const terrain = useNavTerrain(toRef(props, 'me'), toRef(props, 'target'));
const s = computed(() => (props.me ? navState(props.me, props.target, heading.value, terrain.profile.value) : null));

const elev = (m: number) => formatElev(m, settings.units);
/** "Target is 180 ft above you" / "below" / "level with you". */
const rise = computed(() => {
  const t = terrain.stats.value;
  if (!t) return null;
  const d = t.endElev - t.startElev;
  if (Math.abs(d) < 3) return 'Target is about level with you';
  return `Target is ${elev(Math.abs(d))} ${d > 0 ? 'above' : 'below'} you`;
});

/** Elevation profile as SVG paths (viewBox 100 × 30): you at the left, the target at the right. */
const chart = computed(() => {
  const p = terrain.profile.value;
  const t = terrain.stats.value;
  if (!p || !t) return null;
  const pts = p.dist.map((d, i) => [d, p.elev[i]] as const).filter((x): x is readonly [number, number] => x[1] !== null);
  const total = p.dist.at(-1) || 1;
  const lo = Math.min(...pts.map((x) => x[1]));
  // at least 20 m of vertical range, so gentle ground doesn't look like cliffs
  const hi = Math.max(lo + 20, ...pts.map((x) => x[1]));
  const xy = pts.map(([d, e]) => [(d / total) * 100, 28 - ((e - lo) / (hi - lo)) * 24] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  return { line, area: `${line}L100,30L0,30Z`, you: xy[0], end: xy.at(-1)! };
});
const distance = computed(() =>
  !s.value ? '' : props.target.mode === 'walk' && s.value.distanceM < 1600 ? formatYards(s.value.distanceM) : formatDistance(s.value.distanceM, settings.units),
);
const hint = computed(() => (s.value ? turnHint(s.value.relative) : null));
</script>

<template>
  <div v-if="!s" class="banner">
    <MdiIcon :name="mode.icon" color="#fff" />
    <div class="big wait">Waiting for GPS… → {{ target.name }}</div>
    <CompassRose v-if="showCompass" :bearing="bearing" :size="52" @press="$emit('northUp')" />
  </div>
  <div v-else-if="s.arrived" class="banner arrived">
    <MdiIcon name="flag-checkered" :size="26" color="#fff" />
    <div style="flex: 1; min-width: 0">
      <div class="big">Arrived</div>
      <div class="sub">{{ target.name }}</div>
    </div>
    <button class="done" @click="$emit('stop')">Done</button>
  </div>
  <div v-else class="banner">
    <div class="arrow-box">
      <!-- points toward the target relative to the phone; without a compass it shows the compass bearing -->
      <MdiIcon name="arrow-up-bold" :size="44" color="#fff" :rotate="s.relative ?? s.bearing" />
    </div>
    <div style="flex: 1; min-width: 0">
      <div class="big">{{ distance }}</div>
      <div class="sub">{{ s.cardinal }} {{ Math.round(s.bearing) }}°{{ hint ? ` · ${hint}` : '' }} · ~{{ formatEta(s.etaMin) }}</div>
      <div class="sub"><MdiIcon :name="mode.icon" :size="13" color="#ffe0b2" /> {{ target.name }}</div>
    </div>
    <CompassRose v-if="showCompass" :bearing="bearing" :size="52" @press="$emit('northUp')" />
  </div>
  <div v-if="s && !s.arrived" class="terrain">
    <template v-if="terrain.stats.value && chart">
      <div class="trow">
        <span><MdiIcon name="arrow-top-right" :size="14" color="#fff" /> {{ elev(terrain.stats.value.climb) }} up</span>
        <span><MdiIcon name="arrow-bottom-right" :size="14" color="#fff" /> {{ elev(terrain.stats.value.descent) }} down</span>
        <span>steepest {{ Math.round(terrain.stats.value.maxGrade * 100) }}%</span>
      </div>
      <svg class="chart" viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="Elevation profile to the target">
        <path :d="chart.area" fill="rgba(255,255,255,0.22)" />
        <path :d="chart.line" fill="none" stroke="#fff" stroke-width="1.2" vector-effect="non-scaling-stroke" />
        <circle :cx="chart.you[0]" :cy="chart.you[1]" r="2.2" fill="#1e88e5" stroke="#fff" stroke-width="0.8" vector-effect="non-scaling-stroke" />
        <circle :cx="chart.end[0]" :cy="chart.end[1]" r="2.2" fill="#ff6d00" stroke="#fff" stroke-width="0.8" vector-effect="non-scaling-stroke" />
      </svg>
      <div class="trow small">
        <span>You · {{ elev(terrain.stats.value.startElev) }}</span>
        <span>{{ rise }}</span>
        <span>{{ elev(terrain.stats.value.endElev) }}</span>
      </div>
    </template>
    <div v-else-if="terrain.status.value === 'loading'" class="trow small">Loading terrain…</div>
    <div v-else class="trow small">No terrain here yet — it loads with signal, or download an offline map from More → Offline maps. ETA assumes flat ground.</div>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: 14px;
  /* blaze orange, dark enough for white text (5.2:1) */
  background: #c2410c;
  border-radius: 16px;
  padding: 14px 16px;
  align-self: stretch;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
  color: #fff;
  pointer-events: auto;
}
.terrain {
  align-self: stretch;
  background: rgba(40, 20, 0, 0.72);
  border-radius: 12px;
  padding: 8px 12px;
  color: #fff;
  pointer-events: auto;
}
.trow {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
}
.trow span {
  display: flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}
.trow.small {
  font-size: 12px;
  font-weight: 600;
  color: #ffe0b2;
}
.chart {
  display: block;
  width: 100%;
  height: 44px;
  margin: 4px 0 2px;
}
.arrived {
  background: #2e7d32;
}
.arrow-box {
  width: 60px;
  height: 60px;
  border-radius: 30px;
  background: rgba(0, 0, 0, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.big {
  font-size: 30px;
  font-weight: 800;
  line-height: 1.15;
}
.wait {
  font-size: 20px;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.sub {
  color: #fff3e0;
  font-size: 15px;
  font-weight: 600;
  /* wrap rather than run under the compass */
  overflow-wrap: anywhere;
}
.done {
  background: #fff;
  border-radius: 10px;
  padding: 8px 14px;
  border: 0;
  font-weight: 700;
  color: var(--ch-ink);
}
</style>
