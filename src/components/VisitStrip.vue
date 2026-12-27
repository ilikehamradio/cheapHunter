<script setup lang="ts">
// The photos of a visit as a strip of small pictures under the photo in the viewer: tap one to see it large. Only the
// ones in view (and a few beside them) are on the page, whatever the visit's size, and a picture is fetched once the
// strip has stopped there: a visit of a thousand photos asks for a dozen.
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { fmtClock, type PhotoUrls } from '../lib/serverPhotos';
import { inView, type VisitPhoto } from '../lib/visitPhotos';

const props = defineProps<{ photos: VisitPhoto[]; at: number; urls: PhotoUrls }>();
const emit = defineEmits<{ go: [i: number] }>();
const STEP = 58;
const el = ref<HTMLElement | null>(null);
const range = ref<[number, number]>([0, 0]);
const src = reactive(new Map<number, string>());
let timer: ReturnType<typeof setTimeout> | undefined;
let gone = false;

const shown = () => props.photos.slice(...range.value);
function look() {
  const b = el.value;
  range.value = inView(b?.scrollLeft ?? 0, b?.clientWidth || 360, STEP, props.photos.length, 2);
  clearTimeout(timer);
  timer = setTimeout(load, 120);
}
function load() {
  const now = shown();
  // only the pictures in view are held: the ones left behind can be asked for again
  for (const [id, u] of [...src]) if (!now.some((p) => p.id === id)) (props.urls.drop(u), src.delete(id));
  for (const p of now)
    if (!src.has(p.id))
      props.urls.get(p.id, 'thumb').then(
        (u) => (gone || !shown().some((x) => x.id === p.id) ? props.urls.drop(u) : src.set(p.id, u)),
        () => {},
      );
}
/** The photo on screen in the middle. */
function center() {
  if (el.value) el.value.scrollLeft = props.at * STEP - ((el.value.clientWidth || 360) - STEP) / 2;
  look();
}
watch(() => [props.at, props.photos], () => nextTick(center));
onMounted(center);
onBeforeUnmount(() => {
  gone = true;
  clearTimeout(timer);
  src.forEach((u) => props.urls.drop(u));
});
</script>

<template>
  <div ref="el" class="strip" role="group" aria-label="This visit’s photos" data-test="viewer-strip" @scroll.passive="look">
    <div class="row" :style="{ width: `${photos.length * STEP}px` }">
      <button
        v-for="(p, i) in photos.slice(...range)"
        :key="p.id"
        type="button"
        class="tiny"
        :style="{ left: `${(range[0] + i) * STEP}px` }"
        :aria-label="`Photo ${range[0] + i + 1} of ${photos.length}${p.ts ? `, ${fmtClock(p.ts)}` : ''}`"
        :aria-current="range[0] + i === at || undefined"
        @click="emit('go', range[0] + i)"
        @contextmenu.prevent
      >
        <img v-if="src.get(p.id)" :src="src.get(p.id)" alt="" draggable="false" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.strip {
  pointer-events: auto;
  height: 56px;
  margin-top: 8px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.row {
  position: relative;
  height: 52px;
  margin: 0 auto;
}
.tiny {
  position: absolute;
  top: 0;
  width: 52px;
  height: 52px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 8px;
  overflow: hidden;
  background: #222;
  opacity: 0.75;
}
.tiny[aria-current] {
  border-color: #fff;
  opacity: 1;
}
.tiny img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
/* a phone on its side: no room beside the photo (swipe and the arrows go through them) */
@media (max-height: 480px) {
  .strip {
    display: none;
  }
}
</style>
