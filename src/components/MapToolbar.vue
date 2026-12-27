<script setup lang="ts">
import { useIonRouter } from '@ionic/vue';
import MdiIcon from './ui/MdiIcon.vue';

/**
 * The map's bottom toolbar: Spots, Record, Measure, Forecast (the trail-cam forecast), Weather and More. One name per
 * screen, the same on the toolbar, on the More page, on the screen's title and in the How-tos.
 * "Record" starts recording your walk (a red dot; it asks first, see MapPage), and turns into Stop while recording.
 * Saved tracks open from More → Tracks and from the map's "Recording" pill. A long press on Record also opens them.
 * "More" (☰) opens the hunting tools, help and settings; /more is its route. Offline maps live there; /downloads still opens them.
 */
defineProps<{ recording: boolean }>();
const emit = defineEmits<{ record: []; measure: [] }>();
const router = useIonRouter();
</script>

<template>
  <div class="toolbar">
    <button class="tool" @click="router.push('/spots')"><MdiIcon name="map-marker-multiple-outline" :size="24" color="#fff" /><span class="lbl">Spots</span></button>
    <button
      class="tool"
      data-testid="tool-record"
      :style="recording ? { color: 'var(--ch-accent)' } : undefined"
      :aria-label="recording ? 'Stop recording your walk' : 'Record your walk'"
      @click="emit('record')"
      @contextmenu.prevent="router.push('/tracks')"
    >
      <MdiIcon v-if="recording" name="stop-circle" :size="24" color="var(--ch-accent)" />
      <span v-else class="rec-icon" aria-hidden="true"><span class="rec-dot" /></span>
      <span class="lbl">{{ recording ? 'Stop' : 'Record' }}</span>
    </button>
    <button class="tool" @click="emit('measure')"><MdiIcon name="ruler" :size="24" color="#fff" /><span class="lbl">Measure</span></button>
    <button class="tool" data-testid="tool-forecast" @click="router.push('/forecast')">
      <MdiIcon name="paw" :size="24" color="#fff" /><span class="lbl">Forecast</span>
    </button>
    <button class="tool" @click="router.push('/conditions')"><MdiIcon name="weather-partly-cloudy" :size="24" color="#fff" /><span class="lbl">Weather</span></button>
    <button class="tool" data-testid="tool-more" @click="router.push('/more')"><MdiIcon name="menu" :size="24" color="#fff" /><span class="lbl">More</span></button>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-around;
  gap: 2px;
  /* large text: two rows of buttons, every name whole */
  flex-wrap: wrap;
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
  flex: 1 1 0;
  min-width: min-content;
  min-height: 52px;
  justify-content: center;
  padding: 0 1px;
  background: none;
  border: 0;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
}
/* one line per label, never run into the next one: on phones under 360 px the labels tighten a little (still 12 px) */
.lbl {
  display: block;
  max-width: 100%;
  white-space: nowrap;
}
/* the red dot of "Record", the size of the other icons */
.rec-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 2px solid #fff;
  border-radius: 50%;
  box-sizing: border-box;
}
.rec-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--ch-danger, #d32f2f);
}
@media (max-width: 359px) {
  .toolbar {
    margin: 0 4px;
    padding: 4px 1px;
    gap: 1px;
  }
  .tool {
    padding: 0;
  }
  /* a faint line between buttons, so "Measure", "Forecast" and "Weather" read as three words */
  .tool + .tool {
    box-shadow: inset 1px 0 rgba(255, 255, 255, 0.16);
  }
  .lbl {
    font-weight: 500;
    letter-spacing: -0.3px;
  }
}
</style>
