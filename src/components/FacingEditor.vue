<script setup lang="ts">
/**
 * Which way a spot faces, and how wide it sees. Optional on every spot type; no default facing.
 *
 * The spot page asks "Which way does it face?" with eight big word buttons laid out like a compass (North, Northeast,
 * ...) and "Point my phone that way" (reads the phone's compass, live, until Use this). The degrees and view width are
 * behind "Exact degrees and view width". "Not set" shows once (the mini map's badge).
 *
 * The map card's quick edit (`compact`) keeps a slider and an editable number box for the facing, kept in step both
 * ways (the slider sets the box, typing moves the slider), with N/NE/E... presets, open at once. Once a facing is set, the field of view gets its own
 * slider and box (the type's default until changed). A mini map zoomed in on the spot draws the cone and its center
 * line live as either changes. Facing: degrees from true (map) north, clockwise, 0-359; null: not set, shown as
 * such, and Clear goes back to it. Field of view: 1-360 degrees; null: the type's default.
 */
import { computed, effectScope, onUnmounted, ref, watch, type EffectScope } from 'vue';
import { requestCompassPermission, useHeading } from '../composables/useMyLocation';
import {
  COMPASS_NOTE, defaultFov, effectiveFov, FACING_HELP, FACING_PRESETS, FACING_ROSE, facingLabel, facingWords, normalizeFacing, normalizeFov,
} from '../lib/facing';
import FacingMiniMap from './FacingMiniMap.vue';
import UiButton from './ui/UiButton.vue';
import UiChip from './ui/UiChip.vue';
import MdiIcon from './ui/MdiIcon.vue';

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

// ---------- the spot page: compass words ----------
/** "Exact degrees and view width" is open (the slider, the boxes and the note on true north). */
const exact = ref(false);
const words = computed(() => facingWords(props.modelValue));

/** "Point my phone that way": the compass, read live while the panel is open; Use this takes the reading. */
const pointing = ref(false);
const reading = ref<number | null>(null);
/** No reading a few seconds after opening: this phone (or browser) has no compass. */
const noCompass = ref(false);
let scope: EffectScope | null = null;
let waitTimer: ReturnType<typeof setTimeout> | undefined;
function startPoint() {
  requestCompassPermission(); // iOS asks from a tap
  scope = effectScope();
  reading.value = null;
  scope.run(() => {
    const heading = useHeading();
    watch(heading, (h) => (reading.value = h === null ? null : normalizeFacing(h)));
  });
  noCompass.value = false;
  pointing.value = true;
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => (noCompass.value = reading.value === null), 4000);
}
function stopPoint() {
  clearTimeout(waitTimer);
  scope?.stop();
  scope = null;
  pointing.value = false;
}
function takeReading() {
  if (reading.value !== null) set(reading.value);
  stopPoint();
}
onUnmounted(stopPoint);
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

    <!-- the spot page: eight direction words round the question, the compass, and the exact values folded away -->
    <template v-if="!compact">
      <div class="rose" role="group" aria-label="Which way does it face?" data-test="facing-rose">
        <template v-for="(d, i) in FACING_ROSE" :key="i">
          <button
            v-if="d"
            class="dir"
            :class="{ on: modelValue === d.deg }"
            :aria-pressed="modelValue === d.deg"
            :data-test="`facing-dir-${d.short}`"
            @click="set(d.deg)"
          >
            {{ d.label }}
          </button>
          <div v-else class="ask" aria-hidden="true">Which way does it face?</div>
        </template>
      </div>
      <div v-if="modelValue !== null" class="picked" data-test="facing-picked">
        <span>Faces <b>{{ words }}</b> · {{ modelValue }}° · {{ fovShown }}° view</span>
        <button class="clear" data-test="facing-clear" @click="set(null)">Clear</button>
      </div>
      <div v-if="pointing" class="point" role="group" aria-label="Point my phone that way" data-test="facing-pointing">
        <p class="point-how">Hold the phone flat and point its top edge the way the spot faces.</p>
        <div class="point-read" aria-live="polite" data-test="facing-reading">
          {{ reading === null ? (noCompass ? 'No compass reading on this phone. Tap a direction instead.' : 'Waiting for the compass…') : `${facingWords(reading)} · ${reading}°` }}
        </div>
        <p class="point-note muted">{{ COMPASS_NOTE }}</p>
        <div class="point-acts">
          <UiButton style="flex: 1" title="Cancel" kind="secondary" data-test="facing-point-cancel" @click="stopPoint" />
          <UiButton style="flex: 1" title="Use this" icon="check" :disabled="reading === null" data-test="facing-point-use" @click="takeReading" />
        </div>
      </div>
      <UiButton v-else class="point-btn" title="Point my phone that way" icon="compass-outline" data-test="facing-point" @click="startPoint" />
      <button class="more-link" :aria-expanded="exact" data-test="facing-exact" @click="exact = !exact">
        Exact degrees and view width<MdiIcon :name="exact ? 'chevron-up' : 'chevron-down'" :size="18" />
      </button>
    </template>

    <!-- facing: the slider and the number box, kept in step both ways (the spot page: under Exact degrees) -->
    <template v-if="compact || exact">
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
            placeholder="0–359"
            aria-label="Facing in degrees"
            :value="facingText"
            data-test="facing-degrees"
            @input="facingBox.input"
          />
          <span>°</span>
        </span>
      </label>
      <template v-if="compact">
        <div class="now" :class="{ unset: modelValue === null }" data-test="facing-label">{{ label || 'Not set' }}</div>
        <button v-if="modelValue !== null" class="clear" data-test="facing-clear" @click="set(null)">Clear</button>
      </template>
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
      <div v-if="modelValue === null && compact" class="unset-note" data-test="facing-unset">Optional. Move the slider, type the degrees or tap a direction.</div>
    </div>
    <div v-if="compact" class="presets" aria-label="Directions">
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
    </template>
  </div>
</template>

<style scoped>
.facing {
  padding: 12px;
}
/* the spot page: eight word buttons round the question, glove-sized, three across (fits a 320 px phone) */
.rose {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
}
.dir {
  min-height: 52px;
  padding: 4px 2px;
  border: 1.5px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card, #fff);
  color: var(--ch-ink);
  font: inherit;
  /* "Northwest" on one line in a third of a 320 px phone */
  font-size: clamp(13px, 4vw, 15px);
  font-weight: 700;
  /* large text: "North-west" on two lines, never cut off at the card's edge */
  hyphens: auto;
  overflow-wrap: anywhere;
}
.dir.on {
  border-color: var(--ch-brand);
  background: var(--ch-brand);
  color: #fff;
}
.dir:active {
  background: var(--ch-line);
}
.ask {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ch-sub);
}
.picked {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: 15px;
  color: var(--ch-ink);
}
.picked > span {
  flex: 1;
  min-width: 0;
}
.point-btn {
  width: 100%;
  margin-top: 12px;
}
.point {
  margin-top: 12px;
  padding: 12px;
  border: 1.5px solid var(--ch-brand);
  border-radius: 12px;
}
.point-how,
.point-note {
  margin: 0;
  font-size: 13px;
  line-height: 1.35;
}
.point-read {
  margin: 8px 0;
  font-size: 20px;
  font-weight: 700;
  color: var(--ch-ink);
  font-variant-numeric: tabular-nums;
}
.point-acts {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}
.more-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 44px;
  margin: 6px 0 0 -6px;
  padding: 0 6px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 700;
}
.more-link:active {
  background: var(--ch-line);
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
/* the quick edit's rows stay one line each on a 320 px phone: labels don't wrap; the field of view's "Default …" note
   steps aside there (Reset still says it can go back) */
.compact .deg > .muted {
  white-space: nowrap;
}
@media (max-width: 359px) {
  .compact .fov-note {
    display: none;
  }
  .compact .deg-in input {
    width: 56px;
  }
}
/* a short phone (320 x 568, the quick edit above the toolbar): tighter rows and slimmer sliders (the thumb stays 30 px) */
@media (max-height: 700px) {
  .compact .deg-in input {
    min-height: 36px;
    padding-top: 4px;
    padding-bottom: 4px;
  }
  .compact .slider {
    margin-top: 0;
  }
  .compact .slider input {
    height: 36px;
  }
  .compact .presets {
    margin-top: 2px;
  }
  .compact .presets > * {
    min-height: 34px;
  }
  .compact .fov-top {
    margin-top: 6px;
  }
}
</style>
