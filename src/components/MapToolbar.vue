<script setup lang="ts">
import { useIonRouter } from '@ionic/vue';
import MdiIcon from './ui/MdiIcon.vue';

/**
 * The map's bottom toolbar: Spots, Track, Measure, Forecast (the trail-cam forecast), Weather and Settings. One name per
 * screen, the same on the toolbar, in Settings, on the screen's title and in the How-tos.
 * Offline maps moved to Settings; /downloads still opens them.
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
    <button class="tool" data-testid="tool-forecast" @click="router.push('/forecast')">
      <MdiIcon name="paw" :size="24" color="#fff" />Forecast
    </button>
    <button class="tool" @click="router.push('/conditions')"><MdiIcon name="weather-partly-cloudy" :size="24" color="#fff" />Weather</button>
    <button class="tool" @click="router.push('/more')"><MdiIcon name="cog-outline" :size="24" color="#fff" />Settings</button>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-around;
  background: var(--ch-dark);
  margin: 0 8px;
  border-radius: 16px;
  padding: 4px 2px;
}
.tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  flex: 1;
  min-width: 0;
  min-height: 52px;
  justify-content: center;
  background: none;
  border: 0;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
}
</style>
