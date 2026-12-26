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
    <!-- the three tips first and whole: on a short phone nothing of them is behind the buttons -->
    <ul class="tips">
      <li><MdiIcon name="gesture-tap-hold" :size="20" color="var(--ch-brand-ink)" /><span><b>Press and hold</b> the map to mark a spot: a stand, camera or sign.</span></li>
      <li><MdiIcon name="gesture-tap" :size="20" color="var(--ch-brand-ink)" /><span><b>Tap any land</b> to see if it's public and who manages it.</span></li>
      <li><MdiIcon name="help-circle-outline" :size="20" color="var(--ch-brand-ink)" /><span><b>More → How to…</b> answers questions, even with no signal.</span></li>
    </ul>
    <p v-if="!located && denied" class="muted where" data-test="welcome-denied">Location is off. Turn it on to see where you are.</p>
    <!-- one row: where you are (until the map has it) beside Got it -->
    <div class="done">
      <UiButton v-if="!located" title="Use my location" icon="crosshairs-gps" data-test="welcome-locate" @click="emit('locate')" />
      <UiButton title="Got it" kind="secondary" data-test="welcome-done" @click="emit('done')" />
    </div>
  </div>
</template>

<style scoped>
.welcome {
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
}
.title {
  font-size: 17px;
  font-weight: 700;
}
.where {
  margin: 0;
  font-size: 13px;
  line-height: 1.3;
}
.tips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tips li {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  font-size: 14px;
  line-height: 1.3;
}
.done {
  display: flex;
  gap: 10px;
  /* everything fits on an ordinary phone; if it ever doesn't (very large text), the card scrolls and the buttons stay */
  position: sticky;
  bottom: -12px;
  margin: 0 -14px -12px;
  padding: 4px 14px 12px;
  background: var(--ch-card);
}
.done > * {
  flex: 1 1 0;
  min-width: 0;
  padding-left: 8px;
  padding-right: 8px;
}
/* Use my location has the longer words and an icon: more of the row */
.done > [data-test='welcome-locate'] {
  flex-grow: 1.7;
}
</style>
