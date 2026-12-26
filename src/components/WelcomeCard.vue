<script setup lang="ts">
import MdiIcon from './ui/MdiIcon.vue';
import UiButton from './ui/UiButton.vue';

/**
 * First start, right after the legal notice: where you are, and three things to try. Shown once (Got it), on the map
 * above the toolbar; nothing blocks the map behind it.
 */
defineProps<{ located: boolean; denied: boolean }>();
const emit = defineEmits<{ locate: []; done: [] }>();
</script>

<template>
  <div class="map-card welcome" role="region" aria-label="Welcome" data-test="welcome-card" @click.stop @pointerdown.stop @touchstart.stop @touchend.stop>
    <div class="title">Welcome to Cheap Hunter</div>
    <div v-if="!located" class="where">
      <p class="muted">{{ denied ? 'Location is off. Turn it on to see where you are (the blue dot).' : 'Show where you are on the map (the blue dot).' }}</p>
      <UiButton title="Use my location" icon="crosshairs-gps" data-test="welcome-locate" @click="emit('locate')" />
    </div>
    <ul class="tips">
      <li><MdiIcon name="gesture-tap-hold" :size="22" color="var(--ch-brand-ink)" /><span><b>Press and hold</b> the map to mark a spot: a stand, camera or sign.</span></li>
      <li><MdiIcon name="gesture-tap" :size="22" color="var(--ch-brand-ink)" /><span><b>Tap any land</b> to see if it's public and who manages it.</span></li>
      <li><MdiIcon name="help-circle-outline" :size="22" color="var(--ch-brand-ink)" /><span><b>More → How to…</b> answers questions, even with no signal.</span></li>
    </ul>
    <div class="done"><UiButton title="Got it" kind="secondary" data-test="welcome-done" @click="emit('done')" /></div>
  </div>
</template>

<style scoped>
.welcome {
  flex-direction: column;
  gap: 10px;
}
.title {
  font-size: 18px;
  font-weight: 700;
}
.where p {
  margin: 0 0 8px;
}
.tips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.done {
  /* a short phone: the card scrolls inside (the room under the map buttons), Got it stays in view at its bottom */
  position: sticky;
  bottom: 0;
  margin: 0 -14px -14px;
  padding: 8px 14px 14px;
  background: var(--ch-card);
}
.done > * {
  width: 100%;
}
.tips li {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  font-size: 15px;
  line-height: 1.3;
}
</style>
