<script setup lang="ts">
/**
 * Bars over time (hours of the day, days, weeks), each with its likely range. Counts are solid bars with a thin range line; a
 * forecast is its range alone, with the estimate as a line in it, beside how it usually is. Hatched: no camera watched. A small
 * triangle: something changed at the cameras. Tap, point or use the arrow keys: the words are under the chart.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ChartReadout from './ChartReadout.vue';
import { scaleTop, type ChartBar } from '../lib/activityStats';

const props = withDefaults(
  defineProps<{
    bars: ChartBar[];
    /** What the chart shows, for a screen reader */
    label: string;
    /** "Hour", "Day", "Week" */
    what: string;
    unit?: '%' | '';
    /** A forecast: the range is the bar */
    forecast?: boolean;
    /** Only how it was lately, not a prediction: drawn in gray */
    history?: boolean;
    /** The least width of a bar's place, in px: more bars than fit scroll sideways, the newest first on screen */
    slot?: number;
    /** The top of the scale, when several charts share one */
    top?: number;
  }>(),
  { unit: '', forecast: false, history: false, slot: 10, top: undefined },
);
const most = computed(() => props.top ?? scaleTop(props.bars, props.unit === '%' ? 10 : 2));
const at = (v: number) => `${(100 * Math.min(v, most.value)) / most.value}%`;
const picked = ref<number | null>(null);
const bar = computed(() => (picked.value === null ? null : (props.bars[picked.value] ?? null)));
const live = (i: number) => !!props.bars[i] && props.bars[i].none !== 'blank';
const near = (i: number, k: number): number | null => {
  for (let j = i + k; j >= 0 && j < props.bars.length; j += k) if (live(j)) return j;
  return null;
};
/** From nothing picked, ‹ starts at the last bar and › at the first. */
const goes = (k: number) => near(picked.value ?? (k > 0 ? -1 : props.bars.length), k);
const scroller = ref<HTMLElement | null>(null);
const plot = ref<HTMLElement | null>(null);
function pick(i: number | null) {
  if (i === null) return;
  picked.value = i;
  const el = scroller.value, w = plot.value?.clientWidth ?? 0;
  if (!el || !w || w <= el.clientWidth) return;
  const x = ((i + 0.5) * w) / props.bars.length;
  if (x < el.scrollLeft + 20) el.scrollLeft = x - 40;
  else if (x > el.scrollLeft + el.clientWidth - 20) el.scrollLeft = x - el.clientWidth + 40;
}
function point(e: MouseEvent) {
  const r = plot.value?.getBoundingClientRect();
  if (!r?.width) return;
  const i = Math.max(0, Math.min(props.bars.length - 1, Math.floor(((e.clientX - r.left) / r.width) * props.bars.length)));
  if (live(i)) picked.value = i;
}
const hover = (e: PointerEvent) => e.pointerType === 'mouse' && point(e);
function key(e: KeyboardEvent) {
  const to = { ArrowRight: () => goes(1), ArrowUp: () => goes(1), ArrowLeft: () => goes(-1), ArrowDown: () => goes(-1), Home: () => near(-1, 1), End: () => near(props.bars.length, -1) }[e.key];
  if (!to) return;
  e.preventDefault();
  pick(to());
}
/** More bars than fit: the hint says there are earlier ones to the side. */
const wide = ref(false);
const measure = () => void (wide.value = !!scroller.value && scroller.value.scrollWidth > scroller.value.clientWidth + 4);
const newest = () => void nextTick(() => {
  measure();
  if (scroller.value) scroller.value.scrollLeft = scroller.value.scrollWidth;
});
let sized: ResizeObserver | null = null;
onMounted(() => {
  newest();
  if (typeof ResizeObserver !== 'function' || !scroller.value) return;
  sized = new ResizeObserver(measure);
  sized.observe(scroller.value);
});
onBeforeUnmount(() => sized?.disconnect());
watch(() => props.bars, (now, before) => {
  const had = picked.value === null ? null : before[picked.value]?.key;
  const i = had == null ? -1 : now.findIndex((b) => b.key === had && b.none !== 'blank');
  picked.value = i < 0 ? null : i;
  if (now.length !== before.length) newest();
});
</script>

<template>
  <div class="ab" :class="{ forecast, history }" data-test="bars">
    <div class="ab-frame">
      <div class="ab-y" aria-hidden="true"><span v-for="v in [most, most / 2, 0]" :key="v" :style="{ bottom: at(v) }">{{ v.toLocaleString() }}{{ unit }}</span></div>
      <div ref="scroller" class="ab-scroll">
        <div
          ref="plot"
          class="ab-plot"
          :style="{ minWidth: `${bars.length * slot}px` }"
          role="slider"
          tabindex="0"
          :aria-label="label"
          aria-valuemin="1"
          :aria-valuemax="bars.length"
          :aria-valuenow="(picked ?? 0) + 1"
          :aria-valuetext="bar ? [`${bar.label}: ${bar.says}`, ...(bar.changes ?? [])].join(' ') : 'Nothing picked. Use the arrow keys.'"
          data-test="bars-plot"
          @click="point"
          @pointermove="hover"
          @keydown="key"
        >
          <i class="ab-grid" style="bottom: 100%" /><i class="ab-grid" style="bottom: 50%" /><i class="ab-grid base" style="bottom: 0" />
          <span v-for="(b, i) in bars" :key="b.key" class="ab-slot" :class="[b.none, { on: i === picked }]" :data-key="b.key">
            <template v-if="b.value !== null">
              <i v-if="forecast" class="ab-range" :style="{ bottom: at(b.low ?? b.value), height: `max(3px, ${at((b.high ?? b.value) - (b.low ?? b.value))})` }" />
              <i v-else class="ab-bar" :style="{ height: at(b.value) }" />
              <i v-if="!forecast && b.low !== undefined && b.high !== undefined" class="ab-line" :style="{ bottom: at(b.low), height: at(b.high - b.low) }" />
              <i v-if="forecast" class="ab-est" :style="{ bottom: at(b.value) }" />
              <i v-if="b.usual != null" class="ab-usual" :style="{ bottom: at(b.usual) }" />
            </template>
            <i v-if="b.changes?.length" class="ab-mark" data-test="bar-mark" />
            <span v-if="b.tick" class="ab-tick" :class="{ first: i === 0, last: i > bars.length - 3 && bars.length > 5 }">{{ b.tick }}</span>
          </span>
        </div>
      </div>
    </div>
    <ChartReadout
      :title="bar ? `${bar.label}:` : undefined"
      :says="bar?.says"
      :more="bar?.changes"
      :hint="`Tap or point at a bar to read it.${wide ? ' Scroll sideways for the rest.' : ''}`"
      :prev="goes(-1) !== null"
      :next="goes(1) !== null"
      :what="what"
      @step="(k) => pick(goes(k))"
    />
  </div>
</template>

<style scoped>
.ab-frame {
  display: flex;
  padding: 4px 12px 0 0;
}
.ab-y {
  position: relative;
  flex: none;
  width: 3.2em;
  height: 150px;
  margin-top: 16px;
  font-size: 12px;
  color: var(--ch-sub);
  font-variant-numeric: tabular-nums;
}
.ab-y span {
  position: absolute;
  right: 6px;
  transform: translateY(50%);
}
.ab-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}
.ab-plot {
  position: relative;
  display: flex;
  height: 150px;
  margin: 16px 0 24px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.ab-plot:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.ab-grid {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--ch-line);
}
.ab-grid.base {
  background: var(--ch-field);
}
.ab-slot {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
}
.ab-slot > i {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
}
.ab-slot.on {
  background: color-mix(in srgb, var(--ch-ink) 12%, transparent);
}
/* no camera watched: hatched from top to bottom, nothing like an empty (zero) place */
.ab-slot.unwatched {
  background: repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--ch-sub) 45%, transparent) 4px 5px);
}
.ab-slot.unwatched.on {
  background-color: color-mix(in srgb, var(--ch-ink) 12%, transparent);
}
.ab-slot.few {
  border-bottom: 3px dotted var(--ch-sub);
  box-sizing: border-box;
}
.ab-bar {
  bottom: 0;
  width: calc(100% - 2px);
  max-width: 24px;
  min-height: 2px;
  background: var(--ch-brand-ink);
  border-radius: 3px 3px 0 0;
}
.ab-line {
  width: 2px;
  min-height: 2px;
  background: var(--ch-ink);
  box-shadow: 0 0 0 1px var(--ch-card);
}
.ab-range {
  width: calc(100% - 2px);
  max-width: 24px;
  background: color-mix(in srgb, var(--ch-brand-ink) 42%, var(--ch-card));
  border-radius: 3px;
}
.ab-est {
  width: calc(100% - 2px);
  max-width: 24px;
  height: 3px;
  margin-bottom: -1.5px;
  background: var(--ch-brand-ink);
}
.history .ab-range {
  background: color-mix(in srgb, var(--ch-sub) 35%, var(--ch-card));
}
.history .ab-est {
  background: var(--ch-sub);
}
.ab-usual {
  width: 100%;
  height: 0;
  margin-bottom: -1px;
  border-top: 2px dotted var(--ch-ink);
}
.ab-mark {
  top: -13px;
  width: 0;
  height: 0;
  border: 5px solid transparent;
  border-top: 8px solid var(--ch-ink);
  border-bottom: 0;
}
.ab-mark::after {
  content: '';
  position: absolute;
  top: -4px;
  left: -0.5px;
  width: 1px;
  height: 158px;
  background: var(--ch-ink);
  opacity: 0.55;
}
.ab-tick {
  position: absolute;
  top: calc(100% + 5px);
  left: 50%;
  transform: translateX(-50%);
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  color: var(--ch-sub);
}
.ab-tick.first {
  left: 0;
  transform: none;
}
.ab-tick.last {
  left: auto;
  right: 0;
  transform: none;
}
@media (forced-colors: active) {
  .ab-bar,
  .ab-est,
  .ab-line {
    background: CanvasText;
  }
  .ab-range {
    background: none;
    border: 1px solid CanvasText;
  }
}
</style>
