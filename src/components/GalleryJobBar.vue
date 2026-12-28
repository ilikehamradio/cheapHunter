<script setup lang="ts">
/** Save or Share of several photos: how far it is, Cancel, and how it went, under the page (never over it). */
import { onBeforeUnmount, watch } from 'vue';
import UiButton from './ui/UiButton.vue';
import MdiIcon from './ui/MdiIcon.vue';
import { save, share } from '../composables/galleryActions';
import { closeJob, job, photosWord, shareReady, stopJob, zipPhotos } from '../lib/galleryOut';

const again = () => {
  const { left, kind } = job;
  closeJob();
  void (kind === 'share' ? share(left) : save(left));
};
const oneZip = () => {
  const ps = job.zip;
  closeJob();
  void zipPhotos(ps);
};
// all of them got through: said, then gone by itself
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => job.state,
  (s) => {
    clearTimeout(timer);
    if (s === 'over' && !job.left.length && !job.zip.length) timer = setTimeout(closeJob, 8000);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="jobbar" data-test="gallery-job">
    <template v-if="job.state === 'running'">
      <div class="line">
        <span role="status">{{ job.stopped ? 'Stopping…' : `${job.kind === 'share' ? 'Getting ready to share' : 'Saving'}: ${job.done} of ${job.total}` }}</span>
        <UiButton title="Cancel" kind="secondary" data-test="job-cancel" :disabled="job.stopped" @click="stopJob" />
      </div>
      <div class="track" aria-hidden="true"><i :style="{ transform: `scaleX(${job.done / Math.max(1, job.total)})` }" /></div>
    </template>
    <div v-else class="line">
      <span role="status" data-test="job-words">{{ job.words }}</span>
      <div class="acts">
        <UiButton v-if="job.state === 'ready'" title="Share now" icon="share-variant" data-test="job-share-now" @click="shareReady" />
        <UiButton v-if="job.left.length" :title="job.stopped ? 'Save the rest' : 'Retry'" icon="refresh" data-test="job-retry" @click="again" />
        <UiButton v-if="job.partial" :title="`Share the other ${photosWord(job.partial)}`" kind="secondary" data-test="job-partial" @click="shareReady" />
        <UiButton v-if="job.zip.length" title="Some missing? Get one zip" kind="secondary" data-test="job-zip" @click="oneZip" />
        <button type="button" class="x" aria-label="Close" data-test="job-close" @click="closeJob"><MdiIcon name="close" :size="22" /></button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.jobbar {
  padding: 10px 16px;
  background: var(--ch-card);
}
.line,
.acts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.line {
  justify-content: space-between;
  font-size: 15px;
}
.acts {
  margin-left: auto;
}
.x {
  width: 48px;
  height: 46px;
  border: 0;
  background: none;
  color: inherit;
}
.track {
  margin-top: 10px;
  height: 4px;
  border-radius: 2px;
  background: var(--ch-soft-2);
  overflow: hidden;
}
.track i {
  display: block;
  height: 100%;
  background: var(--ch-brand);
  transform-origin: 0 0;
  transition: transform 0.2s linear;
}
</style>
