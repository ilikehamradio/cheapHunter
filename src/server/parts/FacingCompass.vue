<script setup lang="ts">
/**
 * A small north-up compass that shows which way a camera faces and how wide it sees: a cone as wide as the field of
 * view, turned to the facing. Without a width the cone is dashed at a typical trail camera's. No map, nothing fetched.
 */
import { computed } from 'vue';
import { cone, facingWords, TYPICAL_FOV } from '../places';

const props = defineProps<{ facing: number | null; fov: number | null }>();
const path = computed(() => cone(props.fov ?? TYPICAL_FOV, 44));
const TICKS = [0, 45, 90, 135, 180, 225, 270, 315];
</script>

<template>
  <svg class="compass" viewBox="-50 -50 100 100" width="96" height="96" role="img" :aria-label="facingWords(facing, fov)" data-test="compass">
    <circle class="ring" r="47" />
    <line v-for="a in TICKS" :key="a" class="tick" x1="0" y1="-46" x2="0" :y2="a % 90 ? -43 : -40" :transform="`rotate(${a})`" />
    <text class="letter n" x="0" y="-30">N</text>
    <text class="letter" x="33" y="2">E</text>
    <text class="letter" x="0" y="35">S</text>
    <text class="letter" x="-33" y="2">W</text>
    <g v-if="facing !== null" :transform="`rotate(${facing})`" data-test="compass-cone">
      <path class="cone" :class="{ typical: fov === null }" :d="path" />
      <line class="mid" x1="0" y1="0" x2="0" y2="-40" />
    </g>
    <circle class="hub" r="3.2" />
  </svg>
</template>

<style scoped>
.compass {
  flex: none;
}
.ring {
  fill: var(--ch-soft);
  stroke: var(--ch-line);
  stroke-width: 1;
}
.tick {
  stroke: var(--ch-sub);
  stroke-width: 1;
}
.letter {
  font-size: 9px;
  text-anchor: middle;
  dominant-baseline: middle;
  fill: var(--ch-sub);
}
.letter.n {
  fill: var(--ch-ink);
  font-weight: 700;
}
.cone {
  fill: var(--ch-brand);
  fill-opacity: 0.35;
  stroke: var(--ch-brand);
  stroke-width: 1;
}
.cone.typical {
  stroke-dasharray: 3 2;
  fill-opacity: 0.15;
}
.mid {
  stroke: var(--ch-brand);
  stroke-width: 1.5;
}
.hub {
  fill: var(--ch-ink);
}
</style>
