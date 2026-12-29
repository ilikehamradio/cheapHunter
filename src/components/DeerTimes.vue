<script setup lang="ts">
/**
 * Every visit of the last 14 days (Forecast, and the server's own pages): a line a day, newest first, midnight to
 * midnight, with shooting light as a lighter band. A visit in daylight is a solid dot, one at night a small ring; the moon's phase is beside the day, and a mark where it was overhead or underfoot;
 * visits close together sit on lines of their own in the row. A row is one button that opens that day.
 */
import { computed } from 'vue';
import MoonIcon from './MoonIcon.vue';
import { chartSummary, noun, nothingSeen, type ChartDay } from '../lib/deerTimes';

const props = withDefaults(defineProps<{ days: ChartDay[]; name?: string; /** "Wed, Dec 23, 6:38 AM" */ last?: string | null }>(), { name: undefined, last: null });
const emit = defineEmits<{ day: [date: string] }>();
const empty = computed(() => nothingSeen(props.days, props.name));
const HOURS = [{ at: 0, t: '12a' }, { at: 25, t: '6a' }, { at: 50, t: 'noon' }, { at: 75, t: '6p' }, { at: 100, t: '12a' }];
</script>

<template>
  <div class="dt" data-test="deer-times">
    <p v-if="empty" class="dt-empty" data-test="times-empty">{{ empty }}</p>
    <div v-else :class="['dt-plot', { moons: days.some((d) => d.moon) }]">
      <p class="dt-sr" data-test="times-summary">{{ chartSummary(days, name) }}</p>
      <div class="dt-axis" aria-hidden="true"><span v-for="h in HOURS" :key="h.at" :style="{ left: `${h.at}%` }" :class="{ first: h.at === 0, last: h.at === 100 }">{{ h.t }}</span></div>
      <button v-for="d in days" :key="d.date" type="button" class="dt-row" :aria-label="`${d.said}. See this day`" :data-date="d.date" data-test="times-day" @click="emit('day', d.date)">
        <span class="dt-day"><span>{{ d.label }}</span><MoonIcon v-if="d.moon" :phase="d.moon.phase" /></span>
        <span class="dt-track">
          <span v-if="d.light && !d.none" class="dt-light" :style="{ left: `${d.light.left}%`, width: `${d.light.width}%` }" />
          <span v-if="d.none" class="dt-none"><span>no camera running</span></span>
          <template v-else>
            <i v-for="x in d.off" :key="`o${x.left}`" class="dt-off" :style="{ left: `${x.left}%`, width: `${x.width}%` }" />
            <i v-for="h in [0, 25, 50, 75, 100]" :key="h" class="dt-line" :style="{ left: `${h}%` }" />
            <i v-for="(x, i) in d.dots" :key="`d${i}`" :class="['dt-dot', { lit: x.day }]" :style="{ left: `${x.left}%`, top: `calc(50% + ${x.lane * 9}px)` }" />
          </template>
          <i v-for="m in d.moon?.marks" :key="`m${m.over}`" :class="['dt-moon', { over: m.over }]" :style="{ left: `${m.left}%` }" data-test="moon-mark" />
        </span>
      </button>
      <div class="dt-key" aria-hidden="true">
        <span><i class="dt-dot lit" />in daylight</span><span><i class="dt-dot" />at night</span><span><i class="dt-sw" />shooting light</span><span v-if="days.some((d) => d.off.length)"><i class="dt-sw dt-off" />no camera</span><template v-if="days.some((d) => d.moon?.marks.length)"><span><i class="dt-moon over" />moon overhead</span><span><i class="dt-moon" />moon underfoot</span></template>
      </div>
    </div>
    <p v-if="last" class="dt-last" data-test="last-daylight">Last {{ noun(name) }} in daylight: <b>{{ last }}</b></p>
  </div>
</template>

<style scoped>
.dt {
  --band: color-mix(in srgb, var(--ch-sub) 24%, var(--ch-card));
}
.dt p {
  margin: 0;
}
.dt-empty,
.dt-last {
  padding: 12px;
  font-size: 14px;
  line-height: 1.35;
}
.dt-last {
  border-top: 1px solid var(--ch-line);
  color: var(--ch-sub);
}
.dt-last b {
  color: var(--ch-ink);
}
.dt-plot {
  --day: max(52px, 7.2ch);
  padding: 12px;
  container-type: inline-size;
}
.dt-plot.moons {
  --day: max(70px, 9.6ch);
}
.dt-axis {
  position: relative;
  height: 1.5em;
  margin: 0 6px 0 var(--day);
  font-size: 12px;
  color: var(--ch-sub);
}
.dt-axis span {
  position: absolute;
  transform: translateX(-50%);
}
/* large text on a phone (ch follows the text size): only 12a, noon and 12a, so the hours don't run together */
@container (max-width: 24ch) {
  .dt-axis span:nth-child(even) {
    display: none;
  }
}
.dt-axis .first {
  transform: none;
}
.dt-axis .last {
  transform: translateX(-100%);
}
.dt-row {
  display: flex;
  align-items: stretch;
  width: 100%;
  height: 30px;
  margin: 0;
  padding: 0 6px 0 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dt-row:active,
.dt-row:hover {
  background: var(--ch-soft);
}
.dt-row:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -2px;
}
.dt-day {
  flex: none;
  align-self: center;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  padding-right: 8px;
  width: var(--day);
  font-size: 12px;
  white-space: nowrap;
}
.dt-track {
  position: relative;
  flex: 1;
  min-width: 0;
}
.dt-track::before {
  content: '';
  position: absolute;
  z-index: 1;
  left: 0;
  right: 0;
  top: 50%;
  border-top: 1px solid var(--ch-line);
}
.dt-light {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--band);
}
.dt-line {
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px solid var(--ch-line);
}
/* at night: a small ring; in daylight: a bigger solid dot. Both keep an edge of the card's color where they touch */
.dt-dot {
  box-sizing: content-box;
  position: absolute;
  z-index: 2;
  width: 5px;
  height: 5px;
  border: 1.5px solid var(--ch-sub);
  border-radius: 50%;
  background: var(--ch-card);
  box-shadow: 0 0 0 1px var(--ch-card);
  transform: translate(-50%, -50%);
}
.dt-dot.lit {
  z-index: 3;
  width: 10px;
  height: 10px;
  border: 0;
  background: var(--ch-brand-ink);
  box-shadow: 0 0 0 1.5px var(--ch-card);
}
/* the moon: a mark hanging from the row's top edge when it's overhead, standing on the bottom edge when it's underfoot */
.dt-moon {
  position: absolute;
  z-index: 2;
  bottom: 0;
  width: 0;
  height: 0;
  border: 4px solid transparent;
  border-top-width: 0;
  border-bottom: 6px solid var(--ch-sub);
  transform: translateX(-50%);
}
.dt-moon.over {
  top: 0;
  bottom: auto;
  border: 4px solid transparent;
  border-bottom-width: 0;
  border-top: 6px solid var(--ch-star);
}
.dt-key .dt-moon {
  position: static;
  transform: none;
}
.dt-off {
  position: absolute;
  z-index: 1;
  top: 4px;
  bottom: 4px;
  background: repeating-linear-gradient(135deg, var(--ch-card) 0 5px, var(--ch-line) 5px 7px);
}
.dt-none {
  position: absolute;
  z-index: 2;
  inset: 4px 0;
  display: flex;
  justify-content: center;
  background: repeating-linear-gradient(135deg, var(--ch-card) 0 5px, var(--ch-line) 5px 7px);
  font-size: 12px;
  color: var(--ch-sub);
}
.dt-none span {
  align-self: center;
  padding: 0 6px;
  background: var(--ch-card);
}
.dt-key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--ch-sub);
}
.dt-key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dt-key .dt-dot {
  position: static;
  transform: none;
}
.dt-sw,
.dt-key .dt-off {
  position: static;
  width: 14px;
  height: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 2px;
}
.dt-sw:not(.dt-off) {
  background: var(--band);
}
.dt-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
