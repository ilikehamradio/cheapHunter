<script setup lang="ts">
/**
 * The server shell's page frame, in place of components/ui/AppPage.vue (same props and slots, so the app's own
 * screens work unchanged). The four main screens get the shell's navigation bar instead of a back arrow; any other
 * screen (Share, Upload, Storage) keeps the back arrow, which returns to This week when there's no history.
 * Phones: the bar sits at the bottom, in thumb reach. Wide screens: the content is a centered frame, in two columns on a
 * page with several sections (components/ui/UiCols, ../shell.css).
 */
import { IonBackButton, IonButtons, IonContent, IonFooter, IonHeader, IonPage, IonTitle, IonToolbar } from '@ionic/vue';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import MdiIcon from '../../components/ui/MdiIcon.vue';
import ShellNav from '../ShellNav.vue';
import { isTopLevel } from '../nav';

defineProps<{ title: string; noPadBottom?: boolean; onBack?: () => void }>();
const route = useRoute();
const top = computed(() => isTopLevel(route.path));
</script>

<template>
  <ion-page class="shell-page">
    <ion-header>
      <ion-toolbar>
        <ion-buttons v-if="!top || onBack" slot="start">
          <button v-if="onBack" class="page-back" aria-label="Back" data-test="page-back" @click="onBack()"><MdiIcon name="arrow-left" :size="24" /></button>
          <ion-back-button v-else default-href="/forecast" text="" />
        </ion-buttons>
        <ion-title><span class="page-title">{{ title }}</span></ion-title>
        <ion-buttons slot="end">
          <slot name="actions" />
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="shell-col">
        <slot />
      </div>
      <div v-if="!noPadBottom && !$slots.footer" class="page-bottom-space" />
      <!-- laid over the page, under the title bar: each element in it has slot="fixed", so it must sit right in ion-content -->
      <slot name="overlay" />
    </ion-content>
    <ion-footer v-if="$slots.footer || top" class="page-footer" :class="{ 'nav-only': !$slots.footer }">
      <slot name="footer" />
      <ShellNav v-if="top" />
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
.shell-col {
  max-width: 960px;
  margin: 0 auto;
}
</style>
