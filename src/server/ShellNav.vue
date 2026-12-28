<script setup lang="ts">
/**
 * The server shell's navigation: the main screens, one tap each, the current one marked. On a phone it is the bar at
 * the bottom of the main screens; on a wide screen (992 px and up) it is a menu down the left side of every screen
 * (`side`), which also marks the main screen a deeper one belongs to.
 */
import { useIonRouter } from '@ionic/vue';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import MdiIcon from '../components/ui/MdiIcon.vue';
import { forecastServer } from '../lib/forecastServer';
import { canSeeSeason } from '../lib/serverPhotos';
import { canSeeGallery, canSeePatterns } from '../lib/shareAccess';
import { tabOf, tabsFor } from './nav';

const props = defineProps<{ side?: boolean }>();
const route = useRoute();
const router = useIonRouter();
const tabs = computed(() => {
  const p = forecastServer.pairing;
  const t = tabsFor(canSeeSeason(p), canSeePatterns(p), canSeeGallery(p));
  // a guest has nothing to set: the last tab is about this sign-in only
  return forecastServer.pairing?.role === 'admin' ? t : t.map((x) => (x.path === '/account' ? { ...x, label: 'Sign out', icon: 'key-outline' } : x));
});
const testId = computed(() => 'shell-' + (props.side ? 'side' : 'nav'));
const at = computed(() => route.path.replace(/\/+$/, ''));
const here = (p: string) => (props.side ? tabOf(at.value) === p : at.value === p);
function go(p: string) {
  if (at.value !== p) router.navigate(p, 'root', 'replace');
}
</script>

<template>
  <nav class="shell-nav" :class="{ side }" aria-label="Main screens" :data-test="testId">
    <div v-if="side" class="brand">CheapHunter Forecast</div>
    <button
      v-for="t in tabs"
      :key="t.path"
      type="button"
      class="tab"
      :class="{ on: here(t.path) }"
      :aria-current="here(t.path) ? 'page' : undefined"
      :data-test="`${side ? 'side' : 'tab'}-${t.path}`"
      @click="go(t.path)"
    >
      <MdiIcon :name="t.icon" :size="22" />
      <span>{{ t.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.shell-nav {
  display: flex;
  max-width: 960px;
  margin: 0 auto;
}
.tab {
  flex: 1 1 0;
  min-width: 0;
  min-height: 56px;
  border: 0;
  background: none;
  color: var(--ch-sub);
  font: inherit;
  /* large text: as big as the longest word still fits a fifth of the screen; two words take two lines */
  font-size: min(12px, 4.3vw);
  line-height: 1.2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 6px 2px;
  cursor: pointer;
}
.tab span {
  max-width: 100%;
}
.tab.on {
  color: var(--ch-brand-ink);
  font-weight: 600;
}
.tab:focus-visible {
  outline: 2px solid var(--ion-color-primary);
  outline-offset: -2px;
}
@media (hover: hover) {
  .tab:hover {
    background: var(--ch-soft);
  }
}
/* the side menu: a column of rows, icon then name */
.side {
  flex-direction: column;
  max-width: none;
  margin: 0;
  padding: 8px;
  gap: 2px;
}
.brand {
  padding: 14px 12px 16px;
  font-size: 15px;
  font-weight: 700;
  color: var(--ch-ink);
}
.side .tab {
  flex: none;
  flex-direction: row;
  justify-content: flex-start;
  gap: 12px;
  min-height: 0;
  padding: 11px 12px;
  border-radius: 8px;
  font-size: 15px;
}
.side .tab.on {
  background: var(--ch-soft);
}
</style>
