<script setup lang="ts">
// After "Not an animal": more photos of that camera that may show the same stump or salt block, to look at before any is
// cleared (the server's web page has the same, webapp/same.js). Only photos on the screen can be cleared: the ones as
// good as certain start out picked, the others only when tapped. In the page or in the viewer, never over anything.
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import MdiIcon from './ui/MdiIcon.vue';
import type { SameOffer, SamePhoto } from '../lib/sameThing';
import { fmtClock, fmtDay, PhotoUrls } from '../lib/serverPhotos';

const props = defineProps<{ offer: SameOffer; /** "Whole photo" opens the viewer (not from inside it). */ canOpen?: boolean }>();
const emit = defineEmits<{ close: []; open: [i: number]; clear: [picked: SamePhoto[]] }>();

const FIRST = 6;
const all = ref(props.offer.photos.length <= FIRST);
const shown = computed(() => (all.value ? props.offer.photos : props.offer.photos.slice(0, FIRST)));
const sets = computed(() => [shown.value.filter((x) => x.sure), shown.value.filter((x) => !x.sure)]);
const picked = reactive(new Set<number>());
/** Each picture: its address, or null when it couldn't be loaded (it can't be judged, so it can't be picked). */
const pics = reactive(new Map<number, string | null>());
const urls = new PhotoUrls();
const el = ref<HTMLElement | null>(null);

function load(xs: SamePhoto[]) {
  for (const x of xs) {
    if (x.sure) picked.add(x.det_id);
    urls.get(x.det_id, 'crop').then(
      (u) => pics.set(x.det_id, u),
      () => (pics.set(x.det_id, null), picked.delete(x.det_id)),
    );
  }
}
function showAll() {
  all.value = true;
  load(props.offer.photos.slice(FIRST));
}
const toggle = (id: number) => (picked.has(id) ? picked.delete(id) : picked.add(id));
const when = (ts: string) => `${fmtDay(ts.slice(0, 10))}, ${fmtClock(ts)}`;
const ready = computed(() => [...picked].every((id) => pics.get(id)));
const count = computed(() => `${picked.size} ${picked.size === 1 ? 'photo' : 'photos'}`);

onMounted(() => {
  load(shown.value);
  el.value?.scrollIntoView?.({ block: 'nearest' });
});
onBeforeUnmount(() => urls.clear());
</script>

<template>
  <section ref="el" class="same" role="region" aria-label="More photos of the same thing" data-test="same">
    <div class="head">
      <h3>
        {{ offer.total === 1 ? '1 more photo may show' : `${offer.total} more photos may show` }} the same thing. Clear {{ offer.total === 1 ? 'it' : 'them' }} too?
      </h3>
      <button type="button" class="btn" data-test="same-no" @click="emit('close')"><MdiIcon name="close" :size="18" /> No</button>
    </div>
    <p class="muted">These show just that spot. Pick only the ones with <b>no animal</b> there. Other animals in the photo still count.</p>
    <template v-for="(xs, i) in sets" :key="i">
      <p v-if="i === 1 && xs.length">{{ sets[0].length ? 'Not sure about these. ' : '' }}Tap the ones with no animal:</p>
      <div v-if="xs.length" class="grid">
        <div v-for="x in xs" :key="x.det_id" class="card" :class="{ on: picked.has(x.det_id) }">
          <button
            type="button"
            class="tile"
            :aria-pressed="picked.has(x.det_id)"
            :aria-label="when(x.ts)"
            :disabled="!pics.get(x.det_id)"
            :data-det="x.det_id"
            @click="toggle(x.det_id)"
          >
            <img v-if="pics.get(x.det_id)" :src="pics.get(x.det_id)!" alt="" draggable="false" />
            <span v-else>{{ pics.has(x.det_id) ? 'Photo not available' : 'Loading…' }}</span>
            <span v-if="picked.has(x.det_id)" class="tick" aria-hidden="true"><MdiIcon name="check" :size="20" color="#fff" /></span>
          </button>
          <span class="date">{{ when(x.ts) }}</span>
          <button v-if="canOpen" type="button" class="btn whole" data-test="same-open" @click="emit('open', offer.photos.indexOf(x))">Whole photo</button>
        </div>
      </div>
    </template>
    <div class="acts">
      <button v-if="!all" type="button" class="btn" data-test="same-all" @click="showAll">Show all {{ offer.photos.length }}</button>
      <button
        type="button"
        class="btn go"
        data-test="same-clear"
        :disabled="!picked.size || !ready"
        @click="emit('clear', offer.photos.filter((x) => picked.has(x.det_id)))"
      >
        {{ picked.size ? `Clear ${count}` : 'Pick photos to clear' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.same {
  grid-column: 1 / -1;
  background: var(--ch-card);
  color: var(--ch-ink);
  border: 2px solid var(--ch-brand);
  border-radius: 12px;
  padding: 12px;
  font-size: 14px;
}
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
h3 {
  margin: 0;
  font-size: 17px;
}
p {
  margin: 8px 0;
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex: none;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-weight: 600;
}
.btn:disabled {
  opacity: 0.5;
}
.go {
  margin-left: auto;
  background: var(--ch-brand);
  color: #fff;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 10px;
}
/* a card: photo, date and its button, all inside the border */
.card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
}
.card.on {
  border-color: var(--ch-brand);
  box-shadow: 0 0 0 2px var(--ch-brand);
}
.tile {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  background: var(--ch-soft);
  color: var(--ch-sub);
  font: inherit;
}
.tile img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.tick {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  padding: 3px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--ch-brand);
}
.date {
  flex: 1 1 auto;
  padding: 6px 8px;
  font-size: 13px;
}
.whole {
  margin: 0 8px 8px;
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.muted {
  color: var(--ch-sub);
}
</style>
