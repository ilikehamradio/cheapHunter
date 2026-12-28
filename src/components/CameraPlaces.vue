<script setup lang="ts">
/**
 * Where the cameras are, for a Privileged share key the owner gave Camera places: each camera, its place and the way it
 * faces, a tap copies the place. Shown only for a key that has it (lib/shareAccess canSeePlaces). Asked for when it's on
 * screen, never saved on this device.
 */
import { onMounted, ref } from 'vue';
import { toast } from '../composables/dialogs';
import { facingLabel } from '../lib/facing';
import { explainError } from '../lib/forecastServer';
import { copyText } from '../lib/platform/share';
import { type CameraPlace, getCameraPlaces } from '../lib/shareAccess';
import UiRow from './ui/UiRow.vue';
import UiSection from './ui/UiSection.vue';

const places = ref<CameraPlace[] | null>(null);
const error = ref('');
async function load() {
  error.value = '';
  try {
    places.value = await getCameraPlaces();
  } catch (e) {
    error.value = explainError(e);
  }
}
onMounted(load);
const at = (c: CameraPlace) => `${c.lat!.toFixed(5)}, ${c.lon!.toFixed(5)}`;
const sub = (c: CameraPlace) =>
  [c.property, c.lat === null ? 'Place not set' : at(c), c.facing === null ? '' : `faces ${facingLabel(c.facing)}`].filter(Boolean).join(' · ');
async function copy(c: CameraPlace) {
  await copyText(at(c));
  await toast(`Copied where ${c.name} is`);
}
</script>

<template>
  <UiSection title="Where the cameras are" data-test="camera-places">
    <UiRow v-if="error" icon="alert-outline" icon-color="var(--ch-danger, #c62828)" label="Couldn’t load the cameras" :sub="`${error} Tap to try again.`" @click="load" />
    <p v-else-if="places && !places.length" class="none">No cameras to show.</p>
    <template v-for="c in error ? [] : (places ?? [])" :key="c.camera">
      <UiRow v-if="c.lat !== null" icon="cctv" :label="c.name" :sub="sub(c)" :aria-label="`${c.name}. ${sub(c)}. Copy its place`" data-test="camera-place" @click="copy(c)">
        <template #right><span class="copy">Copy</span></template>
      </UiRow>
      <UiRow v-else icon="cctv" :label="c.name" :sub="sub(c)" data-test="camera-place" />
    </template>
  </UiSection>
</template>

<style scoped>
.none {
  margin: 0;
  padding: 12px 14px;
  font-size: 14px;
  color: var(--ch-sub);
}
.copy {
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-brand);
}
</style>
