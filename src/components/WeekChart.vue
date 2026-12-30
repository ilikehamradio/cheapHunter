<script setup lang="ts">
/**
 * Week by week: the bar is what happened, the mark is what it said (or, for errors, the bar is this forecast and the mark is
 * the season's average). A week nobody watched is an empty place. Tap, hover or use the arrow keys to read one week; the
 * same numbers are in the table under it (WeeklyAccuracy.vue).
 */
import { computed, ref } from 'vue';
import { pct, slotsOf, type Change, type Week } from '../lib/accuracyParts';

const props = defineProps<{ weeks: Week[]; changes?: Change[]; /** the errors instead of the chances */ errors?: boolean; label: string }>();
const shown = computed(() => slotsOf(props.errors ? props.weeks.filter((w) => w.error !== null && w.usual !== null) : props.weeks, props.changes));
const bar = (w: Week) => (props.errors ? w.error! : w.seen);
const mark = (w: Week) => (props.errors ? w.usual! : w.said);
const top = computed(() => {
  const most = Math.max(...shown.value.slots.flatMap((s) => [bar(s.week), mark(s.week)]), 0), step = props.errors ? 0.02 : most > 0.4 ? 0.2 : 0.1;
  return Math.max(step, Math.ceil(most / step - 1e-9) * step);
});
const num = (v: number) => (props.errors ? v.toFixed(2) : pct(v));
const height = (v: number) => `${(100 * v) / top.value}%`;
const left = (at: number) => `${(100 * at) / shown.value.count}%`;

/** The week read out under the chart: the newest until another is picked. */
const picked = ref<number | null>(null);
const at = computed(() => {
  const i = shown.value.slots.findIndex((s) => s.week.start === picked.value);
  return i < 0 ? shown.value.slots.length - 1 : i;
});
const slot = computed(() => shown.value.slots[at.value]);
const words = computed(() => {
  const s = slot.value;
  if (!s) return '';
  const w = s.week;
  return props.errors ? `error ${w.error!.toFixed(3)}, the season’s average ${w.usual!.toFixed(3)}` : `said ${pct(w.said)}, happened ${pct(w.seen)}, over ${w.hours.toLocaleString()} hours`;
});
const happened = computed(() => slot.value?.changes.map((c) => `${c.date}: ${c.text}`).join(' ') ?? '');
const go = (i: number) => (picked.value = shown.value.slots[Math.max(0, Math.min(shown.value.slots.length - 1, i))]?.week.start ?? null);
function key(e: KeyboardEvent) {
  const to = { ArrowLeft: at.value - 1, ArrowDown: at.value - 1, ArrowRight: at.value + 1, ArrowUp: at.value + 1, Home: 0, End: shown.value.slots.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  go(to);
}
/** The nearest week to a tap, a click or the mouse: nobody has to hit a thin bar. */
function point(e: PointerEvent | MouseEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  if (!box.width) return;
  const x = ((e.clientX - box.left) / box.width) * shown.value.count - 0.5;
  let best = 0;
  shown.value.slots.forEach((s, i) => { if (Math.abs(s.at - x) < Math.abs(shown.value.slots[best].at - x)) best = i; });
  go(best);
}
const hover = (e: PointerEvent) => void (e.pointerType === 'mouse' && point(e));
const ends = computed(() => [shown.value.slots[0], shown.value.slots[shown.value.slots.length - 1]].map((s) => s?.week.label ?? ''));
</script>

<template>
  <div v-if="shown.slots.length" class="wc" data-test="week-chart">
    <p class="wc-key" aria-hidden="true">
      <span><i class="k-bar" />{{ errors ? 'this forecast' : 'happened' }}</span><span><i class="k-mark" />{{ errors ? 'the season’s average' : 'it said' }}</span><span v-if="shown.loose.length || shown.slots.some((s) => s.changes.length)"><i class="k-change" />a change</span>
    </p>
    <div class="wc-body">
      <div class="wc-y" aria-hidden="true"><span>{{ num(top) }}</span><span>{{ num(top / 2) }}</span><span>{{ num(0) }}</span></div>
      <div
        class="wc-plot"
        tabindex="0"
        role="slider"
        :aria-label="label"
        aria-valuemin="1"
        :aria-valuemax="shown.slots.length"
        :aria-valuenow="at + 1"
        :aria-valuetext="`Week of ${slot.week.label}: ${words}${happened ? `. ${happened}` : ''}`"
        data-test="week-plot"
        @keydown="key"
        @click="point"
        @pointermove="hover"
      >
        <i class="wc-line" style="bottom: 50%" /><i class="wc-line" style="bottom: 100%" />
        <span v-for="(s, i) in shown.slots" :key="s.week.start" :class="['wc-col', { on: i === at }]" :style="{ left: left(s.at), width: `${100 / shown.count}%` }">
          <i class="wc-bar" :style="{ height: height(bar(s.week)) }" /><i class="wc-mark" :style="{ bottom: height(mark(s.week)) }" />
          <i v-if="s.changes.length" class="wc-change" data-test="week-change" />
        </span>
        <span v-for="l in shown.loose" :key="`l${l.at}`" class="wc-col" :style="{ left: left(l.at), width: `${100 / shown.count}%` }"><i class="wc-change" data-test="week-change" /></span>
      </div>
    </div>
    <div class="wc-x" aria-hidden="true"><span>{{ ends[0] }}</span><span v-if="shown.slots.length > 1">{{ ends[1] }}</span></div>
    <p class="wc-read" aria-hidden="true" data-test="week-read"><b>Week of {{ slot.week.label }}</b> {{ words }}<template v-if="happened"><br />{{ happened }}</template></p>
  </div>
</template>

<style scoped>
.wc {
  padding: 4px 14px 10px;
  font-size: 12px;
  color: var(--ch-sub);
}
.wc-key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0 0 12px;
}
.wc-key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.k-bar {
  width: 10px;
  height: 12px;
  background: var(--ch-brand-ink);
  border-radius: 3px 3px 0 0;
}
.k-mark {
  width: 14px;
  height: 3px;
  background: var(--ch-ink);
}
.k-change,
.wc-change {
  width: 7px;
  height: 7px;
  background: var(--ch-ink);
  transform: rotate(45deg);
}
.wc-body {
  display: flex;
  gap: 8px;
}
.wc-y {
  display: flex;
  flex: none;
  flex-direction: column;
  justify-content: space-between;
  margin: -0.6em 0;
  text-align: right;
  line-height: 1.2em;
  height: calc(128px + 1.2em);
  font-variant-numeric: tabular-nums;
}
.wc-plot {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 128px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--ch-field);
  cursor: pointer;
  touch-action: manipulation;
}
.wc-plot:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: 3px;
}
.wc-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--ch-line);
}
.wc-col {
  position: absolute;
  top: 0;
  bottom: 0;
}
.wc-col.on {
  background: var(--ch-soft-2);
}
.wc-bar,
.wc-mark {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
}
.wc-bar {
  bottom: 0;
  width: min(20px, calc(100% - 3px));
  background: var(--ch-brand-ink);
  border-radius: 4px 4px 0 0;
}
.wc-mark {
  width: min(26px, 100%);
  height: 3px;
  margin-bottom: -1.5px;
  background: var(--ch-ink);
  box-shadow: 0 0 0 1.5px var(--ch-card);
}
.wc-change {
  position: absolute;
  bottom: -12px;
  left: calc(50% - 3.5px);
}
.wc-x {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-left: 34px;
}
.wc-read {
  min-height: 2.8em;
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.4;
  color: var(--ch-ink);
  overflow-wrap: anywhere;
}
@media (forced-colors: active) {
  .wc-bar,
  .k-bar {
    forced-color-adjust: none;
  }
  .wc-mark,
  .wc-change {
    background: CanvasText;
  }
}
</style>
