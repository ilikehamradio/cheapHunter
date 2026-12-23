<script setup lang="ts">
/**
 * Which way a spot faces: a slider and an editable number box, kept in step both ways (the slider sets the box,
 * typing moves the slider). Extras: an arrow that turns as you go (it can be dragged too) and quick directions.
 * Degrees from true (map) north, clockwise, 0-359; null: not set, shown as such, and Clear goes back to it.
 */
import { computed, ref, watch } from 'vue';
import { angleFrom, FACING_HELP, FACING_PRESETS, facingLabel, normalizeFacing } from '../lib/facing';
import UiChip from './ui/UiChip.vue';

const props = withDefaults(defineProps<{ modelValue: number | null; color?: string }>(), { color: '#37474f' });
const emit = defineEmits<{ 'update:modelValue': [v: number | null] }>();

const svg = ref<SVGSVGElement | null>(null);
const dragging = ref(false);
const text = ref(props.modelValue === null ? '' : String(props.modelValue));
watch(
  () => props.modelValue,
  (v) => {
    if (normalizeFacing(text.value) !== v) text.value = v === null ? '' : String(v);
  },
);
const label = computed(() => facingLabel(props.modelValue));
const set = (v: number | null) => emit('update:modelValue', normalizeFacing(v));

function at(e: PointerEvent) {
  const box = svg.value!.getBoundingClientRect();
  set(angleFrom(box.left + box.width / 2, box.top + box.height / 2, e.clientX, e.clientY));
}
function down(e: PointerEvent) {
  dragging.value = true;
  (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  at(e);
}
function move(e: PointerEvent) {
  if (dragging.value) at(e);
}
function up() {
  dragging.value = false;
}
function slid(e: Event) {
  set(Number((e.target as HTMLInputElement).value));
}
function typed(e: Event) {
  text.value = (e.target as HTMLInputElement).value;
  const v = normalizeFacing(text.value);
  if (text.value.trim() === '') set(null);
  else if (v !== null && inRange(text.value)) set(v);
}
/** A typed value the box can take: a number from 0 to 360 (360 reads as 0). */
const inRange = (t: string) => {
  const n = Number(t.trim().replace(/°/g, ''));
  return t.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 360;
};
const typedBad = computed(() => text.value.trim() !== '' && !inRange(text.value));
const ticks = Array.from({ length: 24 }, (_, i) => i * 15);
</script>

<template>
  <div class="facing">
    <!-- the main control: the slider and the number box, kept in step both ways -->
    <div class="top">
      <label class="deg">
        <span class="muted">Degrees</span>
        <span class="deg-in">
          <input
            class="ch-input"
            :class="{ bad: typedBad }"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            placeholder="Not set"
            aria-label="Facing in degrees"
            :value="text"
            data-test="facing-degrees"
            @input="typed"
          />
          <span>°</span>
        </span>
      </label>
      <div class="now" :class="{ unset: modelValue === null }" data-test="facing-label">{{ label || 'Not set' }}</div>
      <button v-if="modelValue !== null" class="clear" data-test="facing-clear" @click="set(null)">Clear</button>
    </div>
    <p v-if="typedBad" class="err">Enter 0 to 359.</p>
    <div class="slider" :class="{ unset: modelValue === null }">
      <input
        type="range"
        min="0"
        max="359"
        step="1"
        :value="modelValue ?? 0"
        aria-label="Facing slider, degrees from true north"
        :aria-valuetext="label || 'Not set'"
        data-test="facing-slider"
        @input="slid"
      />
      <div class="scale muted" aria-hidden="true"><span>N 0°</span><span>E 90°</span><span>S 180°</span><span>W 270°</span><span>359°</span></div>
      <div v-if="modelValue === null" class="unset-note" data-test="facing-unset">Not set. Move the slider or type the degrees to set it.</div>
    </div>
    <!-- extras: the arrow turns as you go (it can be dragged too), and quick directions -->
    <div class="extras">
      <svg
        ref="svg"
        class="dial"
        :class="{ dragging }"
        viewBox="-100 -100 200 200"
        role="img"
        :aria-label="label ? `Facing ${label}` : 'Facing not set'"
        data-test="facing-dial"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
      >
        <circle r="96" class="face" />
        <line v-for="a in ticks" :key="a" x1="0" :y1="a % 45 ? -90 : -94" x2="0" y2="-82" class="tick" :transform="`rotate(${a})`" />
        <text y="-62" text-anchor="middle" dominant-baseline="middle" class="n">N</text>
        <text x="64" text-anchor="middle" dominant-baseline="middle" class="d">E</text>
        <text y="64" text-anchor="middle" dominant-baseline="middle" class="d">S</text>
        <text x="-64" text-anchor="middle" dominant-baseline="middle" class="d">W</text>
        <g v-if="modelValue !== null" :transform="`rotate(${modelValue})`" data-test="facing-arrow">
          <path d="M0 0 L-46.2 -80 A92 92 0 0 1 46.2 -80 Z" :fill="color" fill-opacity="0.22" />
          <line x1="0" y1="0" x2="0" y2="-70" :stroke="color" stroke-width="7" stroke-linecap="round" />
          <polygon points="0,-92 -14,-64 14,-64" :fill="color" />
        </g>
        <circle r="8" :fill="modelValue === null ? '#b0bec5' : color" stroke="#fff" stroke-width="2" />
      </svg>
      <div class="presets" aria-label="Directions">
        <UiChip v-for="p in FACING_PRESETS" :key="p.label" :label="p.label" :active="modelValue === p.deg" @click="set(p.deg)" />
      </div>
    </div>
    <p class="help muted">{{ FACING_HELP }}</p>
  </div>
</template>

<style scoped>
.facing {
  padding: 12px;
}
.top {
  display: flex;
  align-items: flex-end;
  gap: 14px;
}
.extras {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}
.extras .presets {
  margin-top: 0;
  flex: 1;
}
.err {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--ch-danger);
}
.now.unset {
  color: var(--ch-sub);
  font-style: italic;
}
.dial {
  width: 96px;
  height: 96px;
  flex-shrink: 0;
  touch-action: none;
  cursor: grab;
  outline: none;
  border-radius: 50%;
}
.dial:focus-visible {
  box-shadow: 0 0 0 3px var(--ch-brand);
}
.dial.dragging {
  cursor: grabbing;
}
.face {
  fill: var(--ch-card, #fff);
  stroke: var(--ch-line, #cfd8dc);
  stroke-width: 3;
}
.tick {
  stroke: #90a4ae;
  stroke-width: 2;
}
.n {
  font-size: 22px;
  font-weight: 800;
  fill: #d32f2f;
}
.d {
  font-size: 17px;
  font-weight: 700;
  fill: var(--ch-sub, #607d8b);
}
.hint {
  font-size: 13px;
  fill: var(--ch-sub, #607d8b);
}
.deg {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.deg-in {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 18px;
}
.deg-in input {
  width: 90px;
}
.deg-in .bad {
  border-color: var(--ch-danger);
}
.now {
  padding-bottom: 8px;
  font-size: 18px;
  font-weight: 700;
  color: var(--ch-ink);
}
.clear {
  margin-left: auto;
  align-self: center;
  border: 0;
  background: none;
  padding: 4px 0;
  color: var(--ch-danger, #c62828);
  font: inherit;
  font-weight: 600;
}
.slider {
  margin-top: 12px;
}
.slider input {
  width: 100%;
  height: 36px;
  margin: 0;
  accent-color: var(--ch-brand);
  touch-action: pan-y;
}
/* a big thumb, easy to drag on a phone */
.slider input::-webkit-slider-thumb {
  width: 30px;
  height: 30px;
}
.slider.unset input {
  opacity: 0.45;
}
.scale {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  padding: 0 6px;
}
.unset-note {
  margin-top: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
}
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.help {
  margin: 10px 2px 0;
  font-size: 12px;
  line-height: 1.4;
}
</style>
