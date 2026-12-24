<script setup lang="ts">
/**
 * The offset handle for moving a spot (map/moveHandle.ts), drawn over a map: a crosshair on the spot's exact point, a
 * stem, and a big knob to drag. The knob sits below the spot (above or to the side near the bottom of `room`), and
 * keeps that place while dragged. Only the knob takes touches; the rest lets them through to the map. Used by the
 * main map (the selected spot) and the spot page's mini map.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { computed, onUnmounted, ref, watch } from 'vue';
import { chipSide, knobDrag, placeKnob, STEM_PX, type Room, type Side } from '../map/moveHandle';
import MdiIcon from './ui/MdiIcon.vue';

const props = withDefaults(
  defineProps<{
    map: MlMap | null;
    lngLat: [number, number];
    /** Where the knob may go (container pixels); default: the whole map. */
    room?: Room | null;
    /** Shown in a chip by the knob (e.g. "moved 12 ft"). */
    label?: string | null;
    stem?: number;
  }>(),
  { room: null, label: null, stem: STEM_PX },
);
const emit = defineEmits<{ move: [c: [number, number]]; start: []; end: [] }>();

/** Bumped as the map moves, so the handle follows it. */
const tick = ref(0);
const bump = () => tick.value++;
let bound: MlMap | null = null;
watch(
  () => props.map,
  (m) => {
    bound?.off('move', bump);
    bound?.off('resize', bump);
    bound = m;
    m?.on('move', bump);
    m?.on('resize', bump);
    bump();
  },
  { immediate: true },
);
onUnmounted(() => {
  bound?.off('move', bump);
  bound?.off('resize', bump);
});

/** The side picked when a drag starts, kept until it ends (the knob doesn't jump under the thumb). */
const locked = ref<Side | null>(null);
const drag = knobDrag({
  map: () => props.map,
  spotOffset: () => (geo.value ? [geo.value.x - geo.value.knob[0], geo.value.y - geo.value.knob[1]] : [0, 0]),
  // auto-pan near the edges of the usable map (the same room the knob is placed in)
  room: () => {
    const m = props.map;
    if (!m) return null;
    const c = m.getContainer();
    return props.room ?? { top: 0, left: 0, right: c.clientWidth, bottom: c.clientHeight };
  },
  pos: () => props.lngLat,
  setPos: (c) => emit('move', c),
  onStart: () => {
    locked.value = geo.value?.side ?? null;
    emit('start');
  },
  onEnd: () => {
    locked.value = null;
    emit('end');
  },
});

const geo = computed(() => {
  void tick.value;
  const m = props.map;
  if (!m) return null;
  const c = m.getContainer();
  const p = m.project(props.lngLat);
  const room = props.room ?? { top: 0, left: 0, right: c.clientWidth, bottom: c.clientHeight };
  const placed = placeKnob(p.x, p.y, room, props.stem);
  const s = props.stem;
  const side = locked.value ?? placed.side;
  const knob: [number, number] =
    side === 'below' ? [p.x, p.y + s] : side === 'above' ? [p.x, p.y - s] : side === 'left' ? [p.x - s, p.y] : [p.x + s, p.y];
  return { x: p.x, y: p.y, knob, side, chip: chipSide(knob[0], side, room) };
});
</script>

<template>
  <div v-if="geo" class="move-handle" data-test="move-handle" :data-side="geo.side">
    <svg class="lines" aria-hidden="true">
      <line :x1="geo.x" :y1="geo.y" :x2="geo.knob[0]" :y2="geo.knob[1]" class="stem-casing" />
      <line :x1="geo.x" :y1="geo.y" :x2="geo.knob[0]" :y2="geo.knob[1]" class="stem" />
      <!-- the exact point: a ring and cross, white on dark, readable on any map -->
      <circle :cx="geo.x" :cy="geo.y" r="11" class="ring-casing" />
      <circle :cx="geo.x" :cy="geo.y" r="11" class="ring" />
      <path :d="`M${geo.x - 17} ${geo.y}h34M${geo.x} ${geo.y - 17}v34`" class="cross-casing" />
      <path :d="`M${geo.x - 17} ${geo.y}h34M${geo.x} ${geo.y - 17}v34`" class="cross" />
    </svg>
    <button
      class="knob"
      :style="{ left: `${geo.knob[0]}px`, top: `${geo.knob[1]}px` }"
      aria-label="Drag to move the spot"
      data-test="move-knob"
      @pointerdown="drag.down"
      @pointermove="drag.move"
      @pointerup="drag.up"
      @pointercancel="drag.cancel"
      @touchstart.stop.prevent
      @mousedown.stop
      @click.stop
      @dblclick.stop
      @contextmenu.stop.prevent
    >
      <MdiIcon name="cursor-move" :size="26" />
    </button>
    <div
      v-if="label"
      class="chip"
      data-test="move-chip"
      :class="{ 'chip-left': geo.chip === 'left', 'chip-right': geo.chip !== 'left' }"
      :style="{ left: `${geo.knob[0]}px`, top: `${geo.knob[1]}px` }"
    >
      {{ label }}
    </div>
  </div>
</template>

<style scoped>
.move-handle {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}
.lines {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.stem-casing,
.ring-casing,
.cross-casing {
  stroke: #111;
  stroke-width: 6;
  fill: none;
  stroke-linecap: round;
}
.stem,
.ring,
.cross {
  stroke: #fff;
  stroke-width: 2.5;
  fill: none;
  stroke-linecap: round;
}
.ring {
  stroke: #ffd600;
}
.knob {
  position: absolute;
  width: 56px;
  height: 56px;
  margin: -28px 0 0 -28px;
  border-radius: 28px;
  border: 3px solid #111;
  background: #ffd600;
  color: #111;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 0 0 2px #fff, 0 3px 10px rgba(0, 0, 0, 0.5);
  pointer-events: auto;
  touch-action: none;
  cursor: grab;
}
.knob:active {
  cursor: grabbing;
}
.chip {
  position: absolute;
  transform: translateY(-50%);
  white-space: nowrap;
  background: #111;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  padding: 4px 9px;
  border-radius: 12px;
  pointer-events: none;
}
.chip-right {
  margin-left: 36px;
}
.chip-left {
  transform: translate(-100%, -50%);
  margin-left: -36px;
}
</style>
