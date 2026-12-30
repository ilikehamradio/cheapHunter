<script setup lang="ts">
/**
 * The hours of the day across, a week in each row, the newest on top: darker where the animal came in more of the watched hours.
 * Hatched: no camera watched (never the same as none seen). A triangle and a line: something changed at the cameras that week.
 */
import { computed, ref, watch } from 'vue';
import ChartReadout from './ChartReadout.vue';
import type { HeatWeek } from '../lib/activityStats';
import { hourSpan, hourTick } from '../lib/hourly';

const props = defineProps<{ weeks: HeatWeek[]; label: string }>();
const FIRST = 26;
const all = ref(false);
const shown = computed(() => (all.value ? props.weeks : props.weeks.slice(0, FIRST)));
/** The week's name where a month starts, and on the first row. */
const named = computed(() => shown.value.map((w, i) => i === 0 || (i > 1 && w.start.slice(0, 7) !== shown.value[i - 1].start.slice(0, 7))));
const at = ref<{ start: string; hour: number } | null>(null);
const row = computed(() => (at.value ? shown.value.findIndex((w) => w.start === at.value!.start) : -1));
const cell = computed(() => (at.value && row.value >= 0 ? { week: shown.value[row.value], hour: at.value.hour } : null));
const words = computed(() => (cell.value ? { title: `${cell.value.week.label}, ${hourSpan(cell.value.hour)}:`, says: `${cell.value.week.cells[cell.value.hour].says}.` } : null));
watch(() => props.weeks, () => {
  if (row.value < 0) at.value = null;
});
const grid = ref<HTMLElement | null>(null);
const set = (r: number, h: number) => {
  const w = shown.value[Math.max(0, Math.min(shown.value.length - 1, r))];
  if (w) at.value = { start: w.start, hour: Math.max(0, Math.min(23, h)) };
};
function point(e: MouseEvent) {
  const b = grid.value?.getBoundingClientRect();
  if (b?.width && b.height) set(Math.floor(((e.clientY - b.top) / b.height) * shown.value.length), Math.floor(((e.clientX - b.left) / b.width) * 24));
}
const hover = (e: PointerEvent) => e.pointerType === 'mouse' && point(e);
const MOVES: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], Home: [0, -24], End: [0, 24], PageUp: [-4, 0], PageDown: [4, 0] };
function key(e: KeyboardEvent) {
  const m = MOVES[e.key];
  if (!m) return;
  e.preventDefault();
  if (!cell.value) set(0, 0);
  else set(row.value + m[0], cell.value.hour + m[1]);
}
/** ‹ and ›: the hour before or after, into the next week at midnight. */
const next = (k: number): [number, number] | null => {
  if (!cell.value) return shown.value.length ? [0, 0] : null;
  const h = cell.value.hour + k, r = row.value - (h < 0 ? -1 : h > 23 ? 1 : 0);
  return r < 0 || r >= shown.value.length ? null : [r, (h + 24) % 24];
};
</script>

<template>
  <div class="hh" data-test="heatmap">
    <div class="hh-body">
      <div class="hh-names" aria-hidden="true"><span v-for="(w, i) in shown" :key="w.start"><template v-if="named[i]">{{ w.short }}</template></span></div>
      <div class="hh-main">
        <div
          ref="grid"
          class="hh-grid"
          role="application"
          aria-roledescription="chart"
          tabindex="0"
          :aria-label="`${label}. Use the arrow keys to read it; the numbers are in the table below.`"
          data-test="heat-grid"
          @click="point"
          @pointermove="hover"
          @keydown="key"
        >
          <div v-for="(w, i) in shown" :key="w.start" class="hh-row" :class="{ changed: w.changes.length }" :data-week="w.start">
            <i v-for="(c, h) in w.cells" :key="h" :class="[c.level === null ? 'no' : `l${c.level}`, { on: i === row && h === cell?.hour }]" />
          </div>
        </div>
        <div class="hh-ticks" aria-hidden="true"><span v-for="h in [0, 6, 12, 18]" :key="h" :style="{ left: `${(100 * h) / 24}%` }">{{ hourTick(h) }}</span></div>
      </div>
    </div>
    <button v-if="weeks.length > FIRST" type="button" class="hh-all" data-test="heat-all" @click="all = !all">{{ all ? `Show the newest ${FIRST} weeks` : `Show all ${weeks.length} weeks` }}</button>
    <ChartReadout :title="words?.title" :says="words?.says" :more="cell?.week.changes" hint="Tap or point at a square to read it." :prev="!!next(-1)" :next="!!next(1)" what="Hour" @step="(k) => { const n = next(k); if (n) set(...n); }" />
    <p class="hh-key">
      <span><i class="no" />no camera watched</span><span><i class="l0" />watched, none seen</span>
      <span><i class="l1" /><i class="l2" /><i class="l3" /><i class="l4" />in up to 25%, 50%, 75%, 100% of the hours</span>
      <span v-if="shown.some((w) => w.changes.length)"><i class="k-mark" />a change at the cameras</span>
    </p>
  </div>
</template>

<style scoped>
.hh-body {
  display: flex;
  gap: 14px;
  padding: 12px 14px 0 12px;
}
.hh-names {
  flex: none;
  min-width: 3.2em;
  font-size: 12px;
  line-height: 1.15;
  color: var(--ch-sub);
  white-space: nowrap;
  text-align: right;
}
.hh-names span {
  display: block;
  height: 14px;
}
.hh-main {
  flex: 1;
  min-width: 0;
}
.hh-grid {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.hh-grid:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: 3px;
}
.hh-row {
  position: relative;
  display: flex;
  height: 14px;
}
.hh-row > i {
  flex: 1 1 0;
  min-width: 0;
  margin: 0 2px 2px 0;
}
.no {
  background: repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in srgb, var(--ch-sub) 55%, transparent) 3px 4px);
}
.l0 {
  background: var(--ch-soft-2);
}
.l1 {
  background: color-mix(in srgb, var(--ch-brand-ink) 42%, var(--ch-card));
}
.l2 {
  background: color-mix(in srgb, var(--ch-brand-ink) 60%, var(--ch-card));
}
.l3 {
  background: color-mix(in srgb, var(--ch-brand-ink) 78%, var(--ch-card));
}
.l4 {
  background: var(--ch-brand-ink);
}
.hh-row > .on {
  position: relative;
  z-index: 1;
  outline: 2px solid var(--ch-ink);
  box-shadow: 0 0 0 3px var(--ch-card);
}
/* the line is under the row, where the weeks before the change begin */
.changed::after {
  content: '';
  position: absolute;
  left: -3px;
  right: 2px;
  bottom: 0;
  height: 2px;
  background: var(--ch-ink);
}
.changed::before,
.k-mark {
  content: '';
  width: 0;
  height: 0;
  border: 5px solid transparent;
  border-left: 8px solid var(--ch-ink);
  border-right: 0;
}
.changed::before {
  position: absolute;
  left: -11px;
  bottom: -4px;
}
.hh-ticks {
  position: relative;
  height: 20px;
  font-size: 12px;
  color: var(--ch-sub);
}
.hh-ticks span {
  position: absolute;
  top: 2px;
}
.hh-all {
  width: 100%;
  min-height: 44px;
  border: 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.hh-all:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.hh-key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 10px 14px;
  border-top: 1px solid var(--ch-line);
  font-size: 12px;
  color: var(--ch-sub);
}
.hh-key span {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.hh-key i {
  flex: none;
  width: 12px;
  height: 12px;
}
.hh-key i:last-of-type {
  margin-right: 4px;
}
.hh-key .k-mark {
  width: 0;
  height: 0;
}
@media (forced-colors: active) {
  .hh-row > i,
  .hh-key i {
    forced-color-adjust: none;
  }
}
</style>
