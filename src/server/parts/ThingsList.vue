<script setup lang="ts">
/**
 * Things that aren't animals: the stumps, salt blocks and buckets the owner said are not animals, remembered by
 * camera. Each shows how many photos it keeps out of the counts, with Remove (its photos count again), "See them"
 * for older photos that may show it too (the same panel as after a fix), and "I moved this camera".
 */
import { onMounted, ref } from 'vue';
import SameOfferPanel from '../../components/SameOffer.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { clearSame, undoClear, type SameOffer, type SamePhoto } from '../../lib/sameThing';
import { openWholePhoto } from '../wholePhoto';
import CropThumb from './CropThumb.vue';
import { plural, type ThingCamera, createCamToolsClient } from '../camtools';

const props = defineProps<{ api: ReturnType<typeof createCamToolsClient> }>();
const cams = ref<ThingCamera[] | null>(null);
const error = ref('');
const note = ref('');
const busy = ref('');
const offer = ref<{ thing: number; same: SameOffer } | null>(null);
const undo = ref<(string | number)[]>([]);
const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}` : explainError(e));

async function load() {
  try {
    cams.value = await props.api.things();
    error.value = '';
  } catch (e) {
    if (!cams.value) error.value = explainError(e);
  }
}
onMounted(load);
defineExpose({ load });

async function run(key: string, fn: () => Promise<string>) {
  if (busy.value) return;
  busy.value = key;
  note.value = '';
  error.value = '';
  undo.value = [];
  try {
    note.value = await fn();
    await load();
  } catch (e) {
    error.value = why(e);
  } finally {
    busy.value = '';
  }
}
const remove = (id: number) => run(`rm:${id}`, async () => (await props.api.removeThing(id), 'Removed. Its photos count again.'));
const moved = (camera: string) => run(`moved:${camera}`, async () => (await props.api.cameraMoved(camera), 'Saved. New photos from this camera start fresh.'));
async function see(id: number) {
  if (offer.value?.thing === id) return void (offer.value = null);
  if (busy.value) return;
  busy.value = `see:${id}`;
  error.value = '';
  try {
    const same = await props.api.offer(id);
    offer.value = same ? { thing: id, same } : null;
    if (!same) await load();
  } catch (e) {
    error.value = why(e);
  } finally {
    busy.value = '';
  }
}
/** "Whole photo" under one of the photos that may show the same thing. */
function openOffered(i: number) {
  const det = offer.value?.same.photos[i]?.det_id;
  if (det) openWholePhoto(props.api.cropUrl(det), props.api.wholeUrl(det));
}
async function clear(xs: SamePhoto[]) {
  offer.value = null;
  const r = await clearSame(xs);
  if (r.error) error.value = `Couldn’t clear ${r.photos ? 'all of them' : 'the photos'}. ${why(r.error)}`;
  if (r.photos) {
    note.value = `${plural(r.photos, 'photo')} cleared. ${r.photos === 1 ? 'It doesn’t' : 'They don’t'} count as an animal any more.`;
    undo.value = r.batches;
  }
  setTimeout(load, 1500);
}
async function takeBack() {
  const b = undo.value;
  undo.value = [];
  try {
    await undoClear(b);
    note.value = 'They count again.';
  } catch (e) {
    error.value = `Couldn’t undo. ${why(e)}`;
  }
  void load();
}
</script>

<template>
  <UiSection title="Things that aren’t animals">
    <div class="pad" data-test="things">
      <p v-if="error" class="bad" role="alert" data-test="things-error">{{ error }}</p>
      <div v-if="note" class="said" role="status" data-test="things-note">
        <span>{{ note }}</span>
        <UiButton v-if="undo.length" title="Undo" kind="secondary" data-test="things-undo" @click="takeBack" />
      </div>
      <p v-if="cams && !cams.length" class="hint" data-test="things-none">
        Nothing yet. When the server takes a stump, a salt block or a bucket for an animal, open the photo, tap <b>Wrong animal?</b> and pick <b>Not an animal</b>. The server remembers it here and leaves it out of new photos from that camera.
      </p>
      <p v-else-if="cams" class="hint">Stumps, salt blocks and other things you said are not animals. New photos of them aren’t counted. Remove one and its photos count again.</p>
    </div>
    <template v-for="c in cams ?? []" :key="c.camera">
      <div class="camhead" :data-test="`things-cam-${c.camera}`">
        <b>{{ c.name }}</b>
        <UiButton v-if="c.canMove" title="I moved this camera" kind="secondary" :loading="busy === `moved:${c.camera}`" data-test="things-moved" @click="moved(c.camera)" />
      </div>
      <template v-for="(t, i) in c.things" :key="t.id">
        <div class="thing" data-test="thing">
          <CropThumb v-if="t.det" :small="api.cropUrl(t.det)" :whole="api.wholeUrl(t.det)" :label="`See the whole photo of thing ${i + 1}`" data-test="thing-photo" />
          <span v-else class="nopic" />
          <div class="body">
            <div class="top">
              <div class="words">
                <b>Thing {{ i + 1 }}{{ t.night ? ' (at night)' : '' }}</b>
                <small>{{ t.seen }}{{ t.ended ? `${t.seen ? '. ' : ''}Not looked for in new photos: the camera was moved` : '' }}</small>
              </div>
              <div class="num"><b>{{ t.leftOut.toLocaleString('en-US') }}</b><small>{{ t.leftOut === 1 ? 'photo' : 'photos' }} left out</small></div>
            </div>
            <div class="btns">
              <UiButton v-if="t.more" :title="offer?.thing === t.id ? 'Hide them' : `See ${plural(t.more, 'more photo')}`" kind="secondary" :loading="busy === `see:${t.id}`" data-test="thing-see" @click="see(t.id)" />
              <UiButton title="Remove" kind="ghost" :loading="busy === `rm:${t.id}`" :aria-label="`Remove thing ${i + 1}`" data-test="thing-remove" @click="remove(t.id)" />
            </div>
          </div>
        </div>
        <div v-if="offer?.thing === t.id" class="offer"><SameOfferPanel :offer="offer.same" can-open @open="openOffered" @close="offer = null" @clear="clear" /></div>
      </template>
    </template>
  </UiSection>
</template>

<style scoped>
.pad {
  padding: 12px 14px 4px;
  font-size: 14px;
}
.pad p {
  margin: 0 0 8px;
}
.hint {
  font-size: 13px;
  color: var(--ch-sub);
}
.bad {
  color: var(--ch-danger);
}
.said {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 10px;
  color: var(--ch-brand-ink);
}
.camhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px 14px 6px;
  border-top: 1px solid var(--ch-line);
  font-size: 15px;
}
.thing {
  display: flex;
  gap: 12px;
  padding: 10px 14px;
}
.nopic {
  flex: none;
  width: 64px;
  height: 64px;
  border-radius: 8px;
  background: var(--ch-control);
}
.body {
  flex: 1;
  min-width: 0;
}
.top {
  display: flex;
  gap: 12px;
}
.words {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}
.words small,
.num small {
  display: block;
  font-size: 12px;
  color: var(--ch-sub);
}
.num {
  flex: none;
  text-align: right;
}
.num b {
  font-size: 18px;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
}
.offer {
  padding: 0 14px 12px;
}
</style>
