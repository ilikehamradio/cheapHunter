<script setup lang="ts">
/**
 * On-map compass, shown while the map isn't north-up. The red needle and "N" always point to
 * true north on screen; tap to turn the map back to north up.
 */
withDefaults(defineProps<{ bearing: number; size?: number }>(), { size: 58 });
defineEmits<{ press: [] }>();
</script>

<template>
  <button class="compass" :style="{ width: `${size}px`, height: `${size}px` }" aria-label="Compass: tap for north up" @click="$emit('press')">
    <svg viewBox="-50 -50 100 100" :style="{ transform: `rotate(${-bearing}deg)` }">
      <circle r="47" fill="#fff" stroke="rgba(0,0,0,0.15)" stroke-width="2" />
      <g stroke="#90a4ae" stroke-width="2">
        <line v-for="a in [45, 135, 225, 315]" :key="a" x1="0" y1="-40" x2="0" y2="-34" :transform="`rotate(${a})`" />
      </g>
      <text y="-28" text-anchor="middle" class="n">N</text>
      <text x="33" y="5" text-anchor="middle" class="d">E</text>
      <text y="40" text-anchor="middle" class="d">S</text>
      <text x="-33" y="5" text-anchor="middle" class="d">W</text>
      <polygon points="0,-24 7,0 -7,0" fill="#d32f2f" />
      <polygon points="0,24 7,0 -7,0" fill="#90a4ae" />
      <circle r="3.5" fill="#fff" stroke="#455a64" stroke-width="1.5" />
    </svg>
  </button>
</template>

<style scoped>
.compass {
  flex-shrink: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  pointer-events: auto;
}
svg {
  width: 100%;
  height: 100%;
  display: block;
  transition: transform 0.15s linear;
}
text {
  font-family: Roboto, sans-serif;
  font-weight: 800;
  dominant-baseline: middle;
}
.n {
  font-size: 15px;
  fill: #d32f2f;
}
.d {
  font-size: 12px;
  fill: #455a64;
}
</style>
