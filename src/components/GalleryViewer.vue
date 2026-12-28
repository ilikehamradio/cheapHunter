<script setup lang="ts">
/**
 * The Gallery's open photo: the whole picture, large, with its camera and time, Save and Share. It opens at once with the
 * small picture and sharpens in place; the photos before and after are fetched too, so the next one is ready.
 *
 * The next and previous photo: swipe, the arrows (under the photo on a phone, at its sides on a wide
 * screen; never over it), or the arrow keys. Zoom: pinch, double-tap, the mouse
 * wheel, + and -, or the button; then drag to look around. ✕, Back or Escape closes it.
 *
 * For the owner it says what the photo counts as, with "Wrong animal?" (galleryFix.ts): its picker opens beside the photo,
 * or under it on a phone, and Back or Escape closes that first.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import FixAnimalSheet from './FixAnimalSheet.vue';
import SameOfferPanel from './SameOffer.vue';
import MdiIcon from './ui/MdiIcon.vue';
import { Capacitor } from '@capacitor/core';
import { useBackCloses } from '../composables/backCloses';
import { useDialogFocus } from '../composables/dialogFocus';
import { saveOne, share } from '../composables/galleryActions';
import { useGalleryFix } from '../composables/galleryFix';
import { explainError, isConnectionFailure } from '../lib/forecastServer';
import { getPhoto, photoTime, type GalleryList, type GalleryThumbs, type Place } from '../lib/gallery';
import { job, shareNote, shareReady, showPhoto } from '../lib/galleryOut';
import { clampPan, zoomAround } from '../lib/imageZoom.js';
import { PhotoUnavailable } from '../lib/serverPhotos';
import { canSavePhotos } from '../lib/shareAccess';

const props = defineProps<{ list: GalleryList; thumbs: GalleryThumbs; start: Place; camera: (id: string | null) => string; /** The server says what a photo counts as. */ animals?: boolean; /** An animal was corrected (also when this has closed by then). */ fixed?: () => void }>();
const emit = defineEmits<{ close: []; at: [at: Place] }>();

/** Inside the app's own frame, where its short messages are too: over the body they would be behind the photo. */
const host = document.querySelector<HTMLElement>('ion-app') ?? document.body;
const box = ref<HTMLElement | null>(null);
const stage = ref<HTMLElement | null>(null);
const at = shallowRef<Place>(props.start);
const photo = computed(() => (props.list.rev.value, props.list.photo(at.value)));
const prev = computed(() => (props.list.rev.value, props.list.step(at.value, -1)));
const next = computed(() => (props.list.rev.value, props.list.step(at.value, 1)));
const fix = useGalleryFix(photo, () => !!props.animals, () => props.fixed?.());
const { words, ask, busy, failed, fixing, offer, sheet, panel } = fix;

// ---- the pictures, in memory only: this one and the two beside it

type Full = { stop: AbortController; url: string };
const fulls = new Map<number, Full>();
/** id -> its large picture's address, or why it can't be shown. */
const urls = reactive(new Map<number, string>());
const trouble = reactive(new Map<number, string>());
const small = computed(() => (photo.value ? props.thumbs.urls.get(photo.value.id) : undefined));
const large = computed(() => (photo.value ? urls.get(photo.value.id) : undefined));
const wrong = computed(() => (photo.value ? trouble.get(photo.value.id) : ''));

const why = (e: unknown) => (e instanceof PhotoUnavailable ? e.message : isConnectionFailure(e) ? 'No connection to your server.' : explainError(e));
function drop(id: number) {
  const f = fulls.get(id);
  if (!f) return;
  f.stop.abort();
  if (f.url) URL.revokeObjectURL(f.url);
  fulls.delete(id);
  urls.delete(id);
}
async function fetchFull(id: number) {
  if (fulls.has(id) || trouble.has(id)) return;
  const f: Full = { stop: new AbortController(), url: '' };
  fulls.set(id, f);
  try {
    const { blob } = await getPhoto(id, 'full', f.stop.signal);
    if (f.stop.signal.aborted) return;
    f.url = URL.createObjectURL(blob);
    urls.set(id, f.url);
  } catch (e) {
    if (f.stop.signal.aborted) return;
    drop(id);
    trouble.set(id, why(e));
  }
}
/** It came, and isn't a picture. */
function broken(id: number) {
  drop(id);
  trouble.set(id, 'This photo’s file is damaged and can’t be opened.');
}
/** The photo at `at`, first; then the ones beside it, their places in the list too. */
async function show() {
  const here = at.value,
    now = () => at.value === here && !gone;
  const id = () => props.list.photo(here)?.id;
  lost.value = '';
  try {
    if (!id() && !(await props.list.load(here.key, here.i))) lost.value = 'This photo isn’t in your photo storage any more.';
  } catch (e) {
    if (now()) lost.value = why(e);
    return;
  }
  if (!now() || !id()) return;
  const beside = [next.value, prev.value].filter((p) => p !== null);
  const keep = new Set([here, ...beside].map((p) => props.list.photo(p)?.id));
  for (const k of [...fulls.keys()]) if (!keep.has(k)) drop(k);
  await fetchFull(id()!);
  for (const p of beside) {
    if (!now()) return;
    await props.list.load(p.key, p.i).catch(() => false);
    const q = props.list.photo(p);
    if (now() && q) void fetchFull(q.id);
  }
}
/** The list itself couldn't be read here. */
const lost = ref('');
let gone = false;
function retry() {
  if (photo.value) trouble.delete(photo.value.id);
  void show();
}
function step(d: 1 | -1) {
  const to = d > 0 ? next.value : prev.value;
  if (!to) return;
  at.value = to;
  reset();
  emit('at', to);
  void show();
}

// ---- zoom and pan

const MAX_ZOOM = 6;
const z = reactive({ s: 1, x: 0, y: 0 });
const reset = () => Object.assign(z, { s: 1, x: 0, y: 0 });
const zoomed = computed(() => z.s > 1.01);
const view = () => stage.value!.getBoundingClientRect();
/** Kept over the stage: an edge of the photo never comes past an edge of the view. */
function settle(to: { s: number; x: number; y: number }) {
  const v = view();
  Object.assign(z, to.s <= 1.01 ? { s: 1, x: 0, y: 0 } : { s: to.s, ...clampPan(to, v.width * to.s, v.height * to.s, v.width, v.height) });
}
/** To this size, the point (px, py) of the view staying where it is. */
const zoomTo = (to: number, px: number, py: number) => settle(zoomAround({ s: z.s, x: z.x, y: z.y }, Math.min(MAX_ZOOM, Math.max(1, to)), px, py));
const middle = (to: number) => zoomTo(to, view().width / 2, view().height / 2);

const pts = new Map<number, { x: number; y: number }>();
let pinch: { d: number; s: number } | null = null;
let drag: { x: number; y: number; zx: number; zy: number; moved: boolean } | null = null;
let tapped = { t: 0, x: 0, y: 0 };
const two = () => {
  const [a, b] = [...pts.values()],
    v = view();
  return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2 - v.left, y: (a.y + b.y) / 2 - v.top };
};
function down(e: PointerEvent) {
  if ((e.pointerType === 'mouse' && e.button !== 0) || pts.size >= 2) return;
  try {
    stage.value?.setPointerCapture?.(e.pointerId);
  } catch {
    // the finger is up again already
  }
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 2) (pinch = { d: two().d, s: z.s }), (drag = null);
  else drag = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y, moved: false };
}
function move(e: PointerEvent) {
  const p = pts.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pinch && pts.size === 2) {
    const m = two();
    zoomTo((pinch.s * m.d) / pinch.d, m.x, m.y);
  } else if (drag) {
    const dx = p.x - drag.x,
      dy = p.y - drag.y;
    if (Math.hypot(dx, dy) > 8) drag.moved = true;
    if (zoomed.value) settle({ s: z.s, x: drag.zx + dx, y: drag.zy + dy });
  }
}
function up(e: PointerEvent) {
  if (!pts.delete(e.pointerId)) return;
  if (pinch) {
    if (!pts.size) pinch = null;
    return;
  }
  const d = drag;
  drag = null;
  if (!d || e.type === 'pointercancel') return;
  const dx = e.clientX - d.x,
    dy = e.clientY - d.y;
  if (d.moved) {
    if (!zoomed.value && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) step(dx < 0 ? 1 : -1);
    return;
  }
  // a tap: the second one close to the first zooms in there, or back out
  if (e.timeStamp - tapped.t < 320 && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 40) {
    const v = view();
    tapped.t = 0;
    return zoomTo(zoomed.value ? 1 : 2.5, e.clientX - v.left, e.clientY - v.top);
  }
  tapped = { t: e.timeStamp, x: e.clientX, y: e.clientY };
}
function wheel(e: WheelEvent) {
  const v = view();
  zoomTo(z.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - v.left, e.clientY - v.top);
}
function key(e: KeyboardEvent) {
  // a question over the photo (No share sheet here) has the keys
  if (document.querySelector('ion-alert:not(.overlay-hidden)')) return;
  // the picker's own keys (its buttons, How many at once)
  if (panel.value && e.key !== 'Escape') return;
  if (panel.value) fix.closePanel();
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'Escape') close();
  else if (e.key === '+' || e.key === '=') middle(z.s * 1.5);
  else if (e.key === '-') middle(z.s / 1.5);
  else return;
  e.preventDefault();
}

// ---- life

const open = ref(true);
function close() {
  if (!open.value) return;
  if (panel.value && !Capacitor.isNativePlatform()) {
    // in a browser the picker's step in the history goes first
    window.addEventListener('popstate', close, { once: true });
    return fix.closePanel();
  }
  window.removeEventListener('popstate', close);
  open.value = false;
  emit('close');
}
onMounted(() => {
  window.addEventListener('keydown', key);
  window.addEventListener('resize', reset);
  void show();
});
onBeforeUnmount(() => {
  gone = true;
  window.removeEventListener('keydown', key);
  window.removeEventListener('resize', reset);
  for (const id of [...fulls.keys()]) drop(id);
});
useBackCloses(open, close, 200);
useBackCloses(panel, fix.closePanel, 210);
// the photo has another place beside or over the picker: whole again there, and the keyboard goes along
watch(panel, async (on) => {
  reset();
  await nextTick();
  box.value?.querySelector<HTMLElement>(on ? '.fixwrap button' : '[data-test="gallery-wrong-animal"]')?.focus({ preventScroll: true });
});
useDialogFocus(box, { trap: true, first: () => box.value?.querySelector<HTMLElement>('[data-test="gallery-close"]') });

/** A key that may only look: no Save, no Share. */
const canSave = computed(() => canSavePhotos());
const doing = computed(() => (job.single && job.state === 'running' ? job.kind : ''));
const ready = computed(() => job.single && job.state === 'ready');
// a share is of the photo that's open: the next photo, or closing, lets go of it
watch(() => photo.value?.id ?? null, showPhoto, { immediate: true, flush: 'sync' });
onBeforeUnmount(() => showPhoto(null));
const doShare = () => (ready.value ? void shareReady() : photo.value && void share([photo.value], undefined, true));
</script>

<template>
  <Teleport :to="host">
    <div ref="box" class="gv" :class="{ own: fix.can.value, panel }" role="dialog" aria-modal="true" :aria-label="photo ? `Photo, ${photoTime(photo)}` : 'Photo'" data-test="gallery-viewer">
      <div ref="stage" class="stage" data-test="gallery-stage" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @wheel.prevent="wheel" @contextmenu.prevent>
        <!-- another photo is another element: the last one's picture never shows under this one's name -->
        <div v-if="photo" :key="photo.id" class="hold" data-test="gallery-photo" :style="{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})` }">
          <img v-if="small" :src="small" alt="" draggable="false" />
          <img v-if="large" :src="large" alt="" draggable="false" decoding="async" data-test="gallery-large" @error="broken(photo.id)" />
        </div>
        <span v-if="!large && !wrong && !lost" class="spin wait" role="status" aria-label="Loading" />
      </div>
      <div class="bar top">
        <div class="words" aria-live="polite">
          <b data-test="gallery-camera">{{ photo ? camera(photo.camera) : '' }}</b>
          <span data-test="gallery-time">{{ photo ? photoTime(photo) : 'Loading…' }}</span>
        </div>
        <button type="button" class="round" aria-label="Close" data-test="gallery-close" @click="close"><MdiIcon name="close" :size="26" /></button>
      </div>
      <button v-if="prev && !panel" type="button" class="round side prev" aria-label="Previous photo" data-test="gallery-prev" @click="step(-1)"><MdiIcon name="chevron-left" :size="30" /></button>
      <button v-if="next && !panel" type="button" class="round side next" aria-label="Next photo" data-test="gallery-next" @click="step(1)"><MdiIcon name="chevron-right" :size="30" /></button>
      <div v-if="wrong || lost" class="wrong" role="alert" data-test="gallery-wrong">
        <span>{{ wrong || lost }}</span>
        <button type="button" class="act" @click="retry">Retry</button>
      </div>
      <div class="bar low" data-toast-over>
        <div v-if="fix.can.value" class="what">
          <p v-if="failed" class="failed" role="alert" data-test="gallery-fix-failed">{{ failed.text }}</p>
          <span v-else role="status" data-test="gallery-words"><span v-if="busy" class="spin small" />{{ words }}</span>
          <button v-if="failed" type="button" class="act" data-test="gallery-fix-again" @click="failed.retry()">Try again</button>
          <button v-else-if="ask" type="button" class="act" :aria-expanded="fixing" :disabled="busy" data-test="gallery-wrong-animal" @click="fix.open()">{{ ask }}</button>
        </div>
        <p v-if="canSave" class="note" data-test="gallery-note">{{ shareNote() }}</p>
        <button v-if="canSave" type="button" class="act" data-test="gallery-save" :disabled="!photo || !!doing" @click="photo && saveOne(photo)">
          <span v-if="doing === 'save'" class="spin" /><MdiIcon v-else name="download" :size="20" />Save
        </button>
        <button v-if="canSave" type="button" class="act" data-test="gallery-share" :disabled="!photo || !!doing" @click="doShare">
          <span v-if="doing === 'share'" class="spin" /><MdiIcon v-else name="share-variant" :size="20" />{{ ready ? 'Share now' : 'Share' }}
        </button>
        <button type="button" class="act" data-test="gallery-zoom" :aria-pressed="zoomed" @click="middle(zoomed ? 1 : 2.5)">
          <MdiIcon v-if="zoomed" name="magnify-minus-outline" :size="20" /><MdiIcon v-else name="magnify-plus-outline" :size="20" />Zoom
        </button>
      </div>
      <div v-if="panel" class="fixwrap" data-test="gallery-fix">
        <SameOfferPanel v-if="offer" :offer="offer" @close="fix.closePanel()" @clear="fix.clear" />
        <FixAnimalSheet
          v-else-if="sheet"
          :key="photo?.id"
          :target="sheet.target"
          :photo="sheet.photo"
          :only-first="sheet.only"
          :from="sheet.from"
          :was="sheet.was"
          :most="sheet.most"
          :kinds="sheet.kinds"
          what="This photo"
          @close="fix.closePanel()"
          @pick="fix.pick($event)"
        />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.gv {
  --top: calc(env(safe-area-inset-top, 0px) + 60px);
  /* the arrows' own room, so they never cover the photo: a strip under it, or a gutter at each side */
  --strip: 56px;
  --gutter: 0px;
  --low: calc(env(safe-area-inset-bottom, 0px) + 164px);
  position: fixed;
  inset: 0;
  z-index: 20000;
  background: #000;
  color: #fff;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.stage {
  position: absolute;
  inset: var(--top) calc(env(safe-area-inset-right, 0px) + var(--gutter)) var(--low) calc(env(safe-area-inset-left, 0px) + var(--gutter));
  overflow: hidden;
  touch-action: none;
}
.gv.own {
  --low: calc(env(safe-area-inset-bottom, 0px) + 220px);
}
/* what it counts as, with "Wrong animal?": its line is there from the start, so the photo never jumps */
.what {
  order: -1;
  flex-basis: 100%;
  min-height: 48px;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  font-size: 15px;
  line-height: 1.3;
}
.what > :first-child {
  min-width: 0;
  overflow-wrap: anywhere;
}
.what > :first-child:empty {
  display: none;
}
.what .act {
  flex: none;
}
.failed {
  margin: 0;
  color: #ffb4a8;
}
.spin.small {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 8px;
  vertical-align: -1px;
}
/* the picker: under the photo on a phone, beside it on a wide screen */
.fixwrap {
  position: absolute;
  inset: 42% 0 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px 8px calc(env(safe-area-inset-bottom, 0px) + 8px);
  background: #000;
  user-select: text;
  -webkit-user-select: text;
}
/* Close stays in sight however far the animals are scrolled */
.fixwrap :deep(.fix > .head) {
  position: sticky;
  top: -8px;
  z-index: 1;
  margin: -12px -12px 0;
  padding: 12px 12px 8px;
  border-radius: 12px;
  background: var(--ch-card);
}
.panel .stage {
  bottom: 58%;
}
.panel .bar.low {
  visibility: hidden;
}
@media (min-width: 760px) {
  .gv,
  .gv.own {
    --strip: 0px;
    --gutter: 64px;
    --low: calc(env(safe-area-inset-bottom, 0px) + 108px);
  }
  .what {
    flex-basis: auto;
    margin-right: 18px;
  }
  .fixwrap {
    inset: var(--top) 0 0 auto;
    width: 420px;
  }
  .panel .stage {
    left: 0;
    right: 420px;
    bottom: var(--low);
  }
}
/* beside the picker there's room for the buttons on a big screen only */
@media (min-width: 1200px) {
  .panel .bar.low {
    right: 420px;
    visibility: visible;
  }
}
.hold {
  position: absolute;
  inset: 0;
  transform-origin: 0 0;
}
.hold img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.wait {
  position: absolute;
  right: 14px;
  bottom: 14px;
}
.bar {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  background: rgba(0, 0, 0, 0.72);
}
.bar.top {
  top: 0;
  justify-content: space-between;
  gap: 12px;
  height: var(--top);
  padding: env(safe-area-inset-top, 0px) 8px 0 16px;
}
.bar.low {
  bottom: 0;
  flex-wrap: wrap;
  align-content: center;
  justify-content: center;
  gap: 8px 10px;
  height: var(--low);
  padding: var(--strip) 12px env(safe-area-inset-bottom, 0px);
}
.note {
  order: 1;
  flex-basis: 100%;
  margin: 0;
  text-align: center;
  font-size: 12px;
  line-height: 1.3;
  color: #c6cac3;
}
.words {
  min-width: 0;
  font-size: 13px;
  line-height: 1.35;
  color: #d5d8d2;
}
.words b,
.words span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.words b {
  font-size: 15px;
  color: #fff;
}
.round {
  flex: none;
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 24px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
}
.side {
  position: absolute;
  bottom: calc(var(--low) - var(--strip) + 4px);
  z-index: 1;
  background: rgba(255, 255, 255, 0.16);
}
.prev {
  left: calc(env(safe-area-inset-left, 0px) + 8px);
}
.next {
  right: calc(env(safe-area-inset-right, 0px) + 8px);
}
@media (min-width: 760px), (max-height: 480px) {
  .side {
    top: 50%;
    bottom: auto;
    margin-top: -24px;
  }
}
.act {
  min-height: 48px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font: inherit;
  font-size: 15px;
  font-weight: 600;
}
.act:disabled {
  opacity: 0.6;
}
.gv button:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 2px;
}
.wrong {
  position: absolute;
  left: 50%;
  bottom: calc(var(--low) + 12px);
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100% - 32px);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.85);
  font-size: 14px;
}
.spin {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (max-width: 359px) {
  .bar.low {
    padding-inline: 6px;
    column-gap: 6px;
  }
  .act {
    padding: 0 10px;
    gap: 6px;
  }
}
/* a phone on its side: the photo has the whole height, the bars lie over its edges */
@media (max-height: 480px) {
  .gv,
  .gv.own {
    --strip: 0px;
    --gutter: 64px;
    --low: calc(env(safe-area-inset-bottom, 0px) + 56px);
  }
  .stage {
    top: 0;
    bottom: 0;
  }
  .bar.low {
    flex-wrap: nowrap;
  }
  .what {
    flex: 0 1 auto;
    margin-right: 0;
    padding: 0 4px 0 10px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.72);
  }
  .fixwrap {
    inset: 0 0 0 auto;
    width: 52%;
    padding-top: var(--top);
  }
  .panel .stage {
    inset: 0 52% 0 0;
  }
  .panel .bar.low {
    visibility: hidden;
  }
  .bar {
    background: none;
    pointer-events: none;
  }
  .note {
    display: none;
  }
  .bar > * {
    pointer-events: auto;
  }
  .words {
    padding: 4px 10px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.72);
  }
}
</style>
