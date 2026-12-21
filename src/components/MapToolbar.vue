<script setup lang="ts">
import { useIonRouter } from '@ionic/vue';
import MdiIcon from './ui/MdiIcon.vue';

/**
 * The map's bottom toolbar: Spots, Track, Measure, Forecast (the trail-cam "Hunting Forecast"), Hunt Wx and Settings.
 * Offline areas moved to Settings ("Offline maps"); /downloads still opens them.
 */
defineProps<{ recording: boolean }>();
const emit = defineEmits<{ record: []; measure: [] }>();
const router = useIonRouter();
</script>

<template>
  <div class="toolbar">
    <button class="tool" @click="router.push('/spots')"><MdiIcon name="map-marker-multiple-outline" :size="24" color="#fff" />Spots</button>
    <button class="tool" :style="recording ? { color: 'var(--ch-accent)' } : undefined" @click="emit('record')" @contextmenu.prevent="router.push('/tracks')">
      <MdiIcon :name="recording ? 'stop-circle' : 'record-circle-outline'" :size="24" :color="recording ? 'var(--ch-accent)' : '#fff'" />
      {{ recording ? 'Stop' : 'Track' }}
    </button>
    <button class="tool" @click="emit('measure')"><MdiIcon name="ruler" :size="24" color="#fff" />Measure</button>
    <!-- "Hunting Forecast" doesn't fit a 360 px phone's toolbar, so the label is short; the full name is its accessible name -->
    <button class="tool" aria-label="Hunting Forecast" data-testid="tool-forecast" @click="router.push('/forecast')">
      <MdiIcon name="paw" :size="24" color="#fff" />Forecast
    </button>
    <button class="tool" @click="router.push('/conditions')"><MdiIcon name="weather-partly-cloudy" :size="24" color="#fff" />Hunt Wx</button>
    <button class="tool" @click="router.push('/more')"><MdiIcon name="cog-outline" :size="24" color="#fff" />Settings</button>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-around;
  background: var(--ch-dark);
  margin: 0 10px;
  border-radius: 16px;
  padding: 8px 0;
}
.tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 52px;
  background: none;
  border: 0;
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  font-family: inherit;
}
</style>
