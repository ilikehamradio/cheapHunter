<script setup lang="ts">
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet } from '@ionic/vue';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import DisclaimerGate from './components/DisclaimerGate.vue';
import IncomingShares from './components/IncomingShares.vue';
import { useBackLeaves } from './composables/backLeaves';

useBackLeaves();

/**
 * Android 2/3-button navigation: the app draws edge to edge, and Android 15+ no longer puts a
 * backing behind the buttons, so over dark map imagery the (dark) buttons disappear. A light
 * translucent strip goes behind them. The button bar is 48dp tall; the gesture bar is much
 * shorter and its handle adapts to what's behind it, so it gets nothing.
 */
const buttonNav = ref(false);
let observer: MutationObserver | null = null;
function measure() {
  const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-bottom')) || 0;
  buttonNav.value = px >= 40;
}
onMounted(() => {
  if (Capacitor.getPlatform() !== 'android') return;
  measure();
  // Capacitor sets --safe-area-inset-* on <html> and updates them when the bars change
  observer = new MutationObserver(measure);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  window.addEventListener('resize', measure);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('resize', measure);
});
</script>

<template>
  <ion-app>
    <DisclaimerGate>
      <ion-router-outlet />
      <!-- inside the gate: a share that opens the app for the first time waits until the disclaimer is accepted -->
      <IncomingShares />
    </DisclaimerGate>
    <!-- status bar icons follow the app's light/dark colors; over the map they need a backing too -->
    <div class="status-scrim" aria-hidden="true" />
    <div v-if="buttonNav" class="nav-scrim" aria-hidden="true" />
  </ion-app>
</template>

<style scoped>
.status-scrim {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  height: max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px));
  background: var(--ch-status-scrim);
  pointer-events: none;
  z-index: 100000;
}
.nav-scrim {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  height: var(--safe-area-inset-bottom);
  background: var(--ch-nav-scrim);
  pointer-events: none;
  z-index: 100000;
}
</style>
