<script setup lang="ts">
/**
 * Which way a spot faces, and how wide it sees. Optional on every spot type; no default facing.
 *
 * The main control is a slider and an editable number box for the facing, kept in step both ways (the slider sets
 * the box, typing moves the slider), with N/NE/E... presets. Once a facing is set, the field of view gets its own
 * slider and box (the type's default until changed). A mini map zoomed in on the spot draws the cone and its centre
 * line live as either changes. Facing: degrees from true (map) north, clockwise, 0-359; null: not set, shown as
 * such, and Clear goes back to it. Field of view: 1-360 degrees; null: the type's default.
 */
import { computed, ref, watch } from 'vue';
import { defaultFov, effectiveFov, FACING_HELP, FACING_PRESETS, facingLabel, normalizeFacing, normalizeFov } from '../lib/facing';
import FacingMiniMap from './FacingMiniMap.vue';
import UiChip from './ui/UiChip.vue';

const props = withDefaults(
  defineProps<{
    modelValue: number | null;
    fov?: number | null;
    /** The spot's type (its default field of view). */
    icon: string;
    color?: string;
    lon?: number;
    lat?: number;
    /** Tighter, for the map card's quick edit: no help paragraph (the map itself shows the cone). */
    compact?: boolean;
    /** The mini map offers Move (drag the spot by an offset handle): `move` gives the new [lon, lat]. */
    movable?: boolean;
  }>(),
  { fov: null, color: '#37474f', lon: undefined, lat: undefined, compact: false, movable: false },
);
const emit = defineEmits<{ 'update:modelValue': [v: number | null]; 'update:fov': [v: number | null]; move: [c: [number, number]] }>();

const label = computed(() => facingLabel(props.modelValue));
const set = (v: number | null) => emit('update:modelValue', normalizeFacing(v));
const fovShown = computed(() => effectiveFov(props.icon, props.fov));
const fovDefault = computed(() => defaultFov(props.icon));
/** The type's default is kept as "not set" (null), so it follows the type. */
const setFov = (v: number | null) => {
  const n = normalizeFov(v);
  emit('update:fov', n === null || n === fovDefault.value ? null : n);
};

/** A number box that follows its value, takes what's typed when it's in range, and says when it isn't. */
function box(value: () => number | null, ok: (n: number) => boolean, take: (n: number | null) => void, norm: (t: string) => number | null) {
  const text = ref(value() === null ? '' : String(value()));
  watch(value, (v) => {
    if (norm(text.value) !== v) text.value = v === null ? '' : String(v);
  });
  const inRange = (t: string) => {
    const n = Number(t.trim().replace(/°/g, ''));
    return t.trim() !== '' && Number.isFinite(n) && ok(n);
  };
  const bad = computed(() => text.value.trim() !== '' && !inRange(text.value));
  const input = (e: Event) => {
    text.value = (e.target as HTMLInputElement).value;
    if (text.value.trim() === '') take(null);
    else if (inRange(text.value)) take(norm(text.value));
  };
  return { text, bad, input };
}
const facingBox = box(() => props.modelValue, (n) => n >= 0 && n <= 360, set, normalizeFacing);
const fovBox = box(() => fovShown.value, (n) => n >= 1 && n <= 360, setFov, normalizeFov);
const facingText = facingBox.text;
const facingBad = facingBox.bad;
const fovText = fovBox.text;
const fovBad = fovBox.bad;
const slid = (e: Event) => set(Number((e.target as HTMLInputElement).value));
const slidFov = (e: Event) => setFov(Number((e.target as HTMLInputElement).value));
const hasMap = computed(() => typeof props.lon === 'number' && typeof props.lat === 'number');
</script>

<template>
  <div class="facing" :class="{ compact }">
    <FacingMiniMap
      v-if="hasMap"
      :lon="lon!"
      :lat="lat!"
      :facing="modelValue"
      :fov="fov"
      :icon="icon"
      :color="color"
      :movable="movable"
      @move="emit('move', $event)"
    />

    <!-- facing: the slider and the number box, kept in step both ways -->
    <div class="top">
      <label class="deg">
        <span class="muted">Facing</span>
        <span class="deg-in">
          <input
            class="ch-input"
            :class="{ bad: facingBad }"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            placeholder="Not set"
            aria-label="Facing in degrees"
            :value="facingText"
            data-test="facing-degrees"
            @input="facingBox.input"
          />
          <span>°</span>
        </span>
      </label>
      <div class="now" :class="{ unset: modelValue === null }" data-test="facing-label">{{ label || 'Not set' }}</div>
      <button v-if="modelValue !== null" class="clear" data-test="facing-clear" @click="set(null)">Clear</button>
    </div>
    <p v-if="facingBad" class="err">Enter 0 to 359.</p>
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
      <div v-if="modelValue === null" class="unset-note" data-test="facing-unset">Not set (optional). Move the slider or type the degrees to set it.</div>
    </div>
    <div class="presets" aria-label="Directions">
      <UiChip v-for="p in FACING_PRESETS" :key="p.label" :label="p.label" :active="modelValue === p.deg" @click="set(p.deg)" />
    </div>

    <!-- field of view: once a facing is set (the cone's width) -->
    <template v-if="modelValue !== null">
      <div class="top fov-top">
        <label class="deg">
          <span class="muted">Field of view</span>
          <span class="deg-in">
            <input
              class="ch-input"
              :class="{ bad: fovBad }"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              aria-label="Field of view in degrees"
              :value="fovText"
              data-test="fov-degrees"
              @input="fovBox.input"
            />
            <span>°</span>
          </span>
        </label>
        <div class="fov-note muted" data-test="fov-note">{{ fov === null ? 'Default for this type' : `Default ${fovDefault}°` }}</div>
        <button v-if="fov !== null" class="clear" data-test="fov-reset" @click="setFov(null)">Reset</button>
      </div>
      <p v-if="fovBad" class="err">Enter 1 to 360.</p>
      <div class="slider">
        <input
          type="range"
          min="1"
          max="360"
          step="1"
          :value="fovShown"
          aria-label="Field of view slider, degrees"
          :aria-valuetext="`${fovShown}°`"
          data-test="fov-slider"
          @input="slidFov"
        />
        <div class="scale muted" aria-hidden="true"><span>Narrow</span><span>90°</span><span>180°</span><span>All round</span></div>
      </div>
    </template>
    <p v-if="!compact" class="help muted">{{ FACING_HELP }}</p>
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
  margin-top: 12px;
}
.fov-top {
  margin-top: 18px;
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
.now.unset {
  color: var(--ch-sub);
  font-style: italic;
}
.fov-note {
  padding-bottom: 10px;
  font-size: 13px;
}
/* Clear and Reset: text buttons with a thumb-sized target; a focus ring only for keyboard focus, round the padding */
.clear {
  margin: 0 -10px 0 auto;
  align-self: center;
  border: 0;
  border-radius: 8px;
  background: none;
  min-height: 40px;
  padding: 0 10px;
  color: var(--ch-danger, #c62828);
  font: inherit;
  font-weight: 600;
  white-space: nowrap;
}
.clear:focus {
  outline: none;
}
.clear:focus-visible {
  outline: 2px solid var(--ch-brand);
}
.clear:active {
  background: var(--ch-line);
}
.err {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--ch-danger);
}
.slider {
  margin-top: 10px;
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
  margin: 12px 2px 0;
  font-size: 12px;
  line-height: 1.4;
}
/* the map card's quick edit: label, box, compass reading and Clear on one row; both sliders full size (big thumbs
   for gloves); all eight directions on one row; the slider scale left out (the presets and the reading say it) */
.facing.compact {
  padding: 2px 2px 2px;
}
.compact .top {
  align-items: center;
  gap: 10px;
  margin-top: 2px;
}
.compact .fov-top {
  margin-top: 10px;
}
.compact .deg {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.compact .deg-in {
  font-size: 16px;
}
.compact .deg-in input {
  width: 64px;
}
.compact .now {
  padding-bottom: 0;
  font-size: 16px;
  white-space: nowrap;
}
.compact .fov-note {
  padding-bottom: 0;
  font-size: 12px;
}
.compact .slider {
  margin-top: 4px;
}
.compact .slider input {
  height: 44px;
}
.compact .scale {
  display: none;
}
.compact .presets {
  flex-wrap: nowrap;
  gap: 4px;
  margin-top: 4px;
}
.compact .presets > * {
  flex: 1 1 0;
  min-width: 0;
  min-height: 38px;
  padding: 0 2px;
  font-size: 13px;
  font-weight: 600;
}
.compact .unset-note {
  font-size: 12px;
}
</style>
