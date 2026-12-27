<script setup lang="ts">
import { IonBackButton, IonButtons, IonContent, IonFooter, IonHeader, IonPage, IonTitle, IonToolbar } from '@ionic/vue';
import MdiIcon from './MdiIcon.vue';

/**
 * A screen with a title bar and a back arrow. `onBack`: the screen decides what Back does (e.g. ask about unsaved
 * changes) instead of the plain router back. The `footer` slot stays fixed at the bottom (a Save bar).
 */
defineProps<{ title: string; noPadBottom?: boolean; onBack?: () => void }>();
</script>

<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <button v-if="onBack" class="page-back" aria-label="Back" data-test="page-back" @click="onBack()"><MdiIcon name="arrow-left" :size="24" /></button>
          <ion-back-button v-else default-href="/" text="" />
        </ion-buttons>
        <ion-title><span class="page-title">{{ title }}</span></ion-title>
        <ion-buttons slot="end">
          <slot name="actions" />
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <slot />
      <div v-if="!noPadBottom && !$slots.footer" class="page-bottom-space" />
      <!-- laid over the page, under the title bar: each element in it has slot="fixed", so it must sit right in ion-content -->
      <slot name="overlay" />
    </ion-content>
    <ion-footer v-if="$slots.footer" class="page-footer">
      <slot name="footer" />
    </ion-footer>
  </ion-page>
</template>

<style scoped>
/* a long title, or large text, takes a second line instead of ending in "…" */
.page-title {
  white-space: normal;
  overflow-wrap: normal;
  word-break: normal;
}
.page-back {
  width: 48px;
  height: 48px;
  border: 0;
  background: none;
  color: inherit;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 24px;
}
.page-footer {
  background: var(--ch-bg, var(--ion-background-color));
  border-top: 1px solid var(--ch-line);
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
</style>
