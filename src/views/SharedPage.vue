<script setup lang="ts">
// Something another app shared that can't be opened as a place or as photos (lib/incomingLocation.ts): what it was,
// and the next step as a button. Also shown while a short map link is being looked up.
import { computed } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { useNav } from '../composables/nav';
import { useShareNav } from '../composables/shareNav';
import { findShort, shared, type SharedProblem } from '../lib/incomingLocation';

const { push } = useNav();
const nav = useShareNav();

const WORDS: Record<Exclude<SharedProblem, 'finding'>, { icon: string; title: string; body: string }> = {
  signal: {
    icon: 'wifi-off',
    title: 'Needs signal',
    body: 'That’s a short map link: it only shows where it points online. Try again with signal, or copy the coordinates in the map app and share those.',
  },
  nowhere: {
    icon: 'map-marker-off-outline',
    title: 'That link doesn’t say where it points',
    body: 'Open it in your map app, copy the coordinates there and share those, or search for the place here.',
  },
  link: {
    icon: 'link-variant',
    title: 'That’s a link, not a photo or a place',
    body: 'Sharing photos? In the other app, save the photo to your phone first, then share the photo itself or choose it here. Sharing a place? Share its coordinates or a map link.',
  },
  none: {
    icon: 'map-marker-off-outline',
    title: 'No place in what you shared',
    body: 'Cheap Hunter looks for coordinates (like 33.3000, -108.4500) or a map link. Latitude goes from -90 to 90 and longitude from -180 to 180.',
  },
  empty: {
    icon: 'help-circle-outline',
    title: 'Nothing came with that share',
    body: 'The other app sent no photo, link or text. Try sharing it again, or save the photo to your phone and choose it here.',
  },
};
const words = computed(() => (shared.problem === 'finding' ? null : WORDS[shared.problem]));
const photos = computed(() => shared.problem === 'link' || shared.problem === 'empty');
const place = computed(() => shared.problem === 'nowhere' || shared.problem === 'none');
</script>

<template>
  <AppPage title="Shared with Cheap Hunter">
    <div v-if="!words" class="finding" role="status" data-test="shared-finding">
      <span class="spinner" aria-hidden="true" />
      <p>Finding the place. Short map links only say where they point online, so the app is asking Google.</p>
    </div>
    <UiEmpty v-else :icon="words.icon" :title="words.title" :body="words.body" :data-test="`shared-${shared.problem}`">
      <div class="btns">
        <UiButton v-if="shared.problem === 'signal'" title="Try again" icon="refresh" data-test="shared-again" @click="findShort(nav)" />
        <UiButton v-if="photos" title="Choose photos to upload" icon="image-multiple-outline" data-test="shared-photos" @click="push('/forecast/upload')" />
        <UiButton v-if="place" title="Search for a place" icon="magnify" data-test="shared-search" @click="push('/search')" />
        <UiButton title="Open the map" kind="secondary" icon="map-outline" data-test="shared-map" @click="nav.toMap()" />
      </div>
    </UiEmpty>
  </AppPage>
</template>

<style scoped>
.finding {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 40px;
  text-align: center;
  color: var(--ch-sub);
  font-size: 14px;
  line-height: 1.45;
}
.finding p {
  margin: 0;
}
.spinner {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 3px solid var(--ch-brand);
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.btns {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  width: 100%;
  max-width: 320px;
}
</style>
