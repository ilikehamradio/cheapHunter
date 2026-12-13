<script setup lang="ts">
import { openInMapApp } from '../composables/mapApp';
import { TRAVEL_MODES, type NavTarget } from '../lib/navigation';
import MdiIcon from './ui/MdiIcon.vue';

/** Bottom bar while navigating: follow / north-up vs facing / travel mode / map-app directions / End. Replaces the normal toolbar. */
defineProps<{ target: NavTarget; following: boolean; facing: boolean }>();
defineEmits<{ follow: []; orientation: []; mode: []; end: [] }>();
const SHORT = { walk: 'Walking', utv: 'UTV', truck: 'Truck' } as const;
</script>

<template>
  <div class="controls">
    <button class="ctrl" :class="{ active: following }" :aria-label="following ? 'Stop following' : 'Follow me'" @click="$emit('follow')">
      <MdiIcon :name="following ? 'navigation' : 'crosshairs-gps'" :size="24" color="#fff" />
      <span>{{ following ? 'Following' : 'Follow me' }}</span>
    </button>
    <button
      class="ctrl"
      :class="{ active: facing }"
      :aria-label="facing ? 'Map turns with you; tap for north up' : 'North up; tap to turn the map with you'"
      @click="$emit('orientation')"
    >
      <MdiIcon :name="facing ? 'navigation-variant' : 'compass-outline'" :size="24" color="#fff" />
      <span>{{ facing ? 'Facing' : 'North up' }}</span>
    </button>
    <button class="ctrl" :aria-label="`Travel mode: ${TRAVEL_MODES[target.mode].label}. Tap to change`" @click="$emit('mode')">
      <MdiIcon :name="TRAVEL_MODES[target.mode].icon" :size="24" color="#fff" />
      <span>{{ SHORT[target.mode] }}</span>
    </button>
    <button class="ctrl" aria-label="Directions in your map app" @click="openInMapApp(target)">
      <MdiIcon name="directions" :size="24" color="#fff" />
      <span>Map app</span>
    </button>
    <button class="end" aria-label="End navigation" @click="$emit('end')">
      <MdiIcon name="close-circle" :size="24" color="#fff" />
      <span>End</span>
    </button>
  </div>
</template>

<style scoped>
.controls {
  display: flex;
  gap: 6px;
  background: var(--ch-dark);
  margin: 0 10px;
  border-radius: 16px;
  padding: 8px;
  pointer-events: auto;
}
.ctrl {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 8px 0;
  border-radius: 12px;
  border: 0;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  min-width: 0;
}
.active {
  background: #1a73e8;
}
.end {
  flex: 1.1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 12px;
  border: 0;
  background: #c62828;
  color: #fff;
  font-size: 16px;
  font-weight: 800;
}
</style>
