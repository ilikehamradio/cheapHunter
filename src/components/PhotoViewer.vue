<script setup lang="ts">
// Full-screen photo viewer for the Season log: pinch or double-tap to zoom, drag to look around, swipe (or the arrows)
// for the day's other photos, Back or × to close. Photos are fetched with the key in a header into memory only, the
// one on screen and its neighbors; every other object URL is revoked as you move on, and all of them on close.
// No save or share button: a share key's photos are for viewing only (the server's rule); on the server's own pages
// the owner has Download, as on its older pages. For the owner, a photo
// from a Season log card has "Wrong animal?": the picker (FixAnimalSheet) opens in the lower part of the viewer,
// with the photo still above it; picking closes it, and so do Back, Esc, a swipe or its ✕ Close.
import { useBackButton } from '@ionic/vue';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import MdiIcon from './ui/MdiIcon.vue';
import { isConnectionFailure } from '../lib/forecastServer';
import { PhotoUnavailable, PhotoUrls } from '../lib/serverPhotos';
import FixAnimalSheet from './FixAnimalSheet.vue';
import SameOfferPanel from './SameOffer.vue';
import type { SameOffer, SamePhoto } from '../lib/sameThing';
import type { FixFailure } from '../composables/seasonFixes';
import type { FixPick, FixPlace, FixTarget } from '../lib/fixAnimal';

/**
 * key: its card's. fix: for the owner, what "Wrong animal?" fixes (this photo, as the animal it was shown as) and the
 * visit it's from (at).
 */
export type ViewerItem = { id: number; key: string; caption: string; ts?: string; fix?: { target: FixTarget; from: string | null; was: string; at: FixPlace } };
/**
 * saving, failed: fixes on their way or not saved, by card key. offer: after "Not an animal" on the photo of this key,
 * more photos of the same thing. dayLink: "Show this day" on photos with a time (ts), for the owner.
 */
const props = defineProps<{ items: ViewerItem[]; start: number; guest: boolean; saving?: Map<string, number>; failed?: Map<string, FixFailure>; offer?: { same: SameOffer; key: string } | null; dayLink?: boolean }>();
/** fix: picked in "Wrong animal?" for this photo (the screen shows it and saves it; the picker has closed). */
const emit = defineEmits<{ close: []; fix: [item: ViewerItem, p: FixPick]; clear: [xs: SamePhoto[]]; offerClose: []; day: [day: string] }>();
const fixing = ref(false);
function closeFix() {
  fixing.value = false;
}
function picked(p: FixPick) {
  const it = item.value;
  closeFix();
  if (it) emit('fix', it, p);
}

const index = ref(Math.min(Math.max(0, props.start), Math.max(0, props.items.length - 1)));
const item = computed(() => props.items[index.value]);
const offering = computed(() => (!fixing.value && item.value && props.offer?.key === item.value.key ? props.offer.same : null));
/** Back and Esc close what's open under the photo first, then the viewer. */
const leave = () => (fixing.value ? closeFix() : offering.value ? emit('offerClose') : emit('close'));
/** Download: only on the server's own pages (never in the phone app), and only for the owner. */
const canSave = computed(() => import.meta.env.VITE_SHELL === 'server' && !props.guest);
const fileName = computed(() => `photo-${item.value?.id}${item.value?.ts ? `-${item.value.ts.slice(0, 16).replace(/[^0-9]/g, '')}` : ''}.jpg`);
const day = computed(() => (props.dayLink && !props.guest && /^\d{4}-\d\d-\d\dT/.test(item.value?.ts ?? '') ? item.value!.ts!.slice(0, 10) : ''));
const urls = new PhotoUrls(2);
const loaded = reactive(new Map<number, string>());
const noPhoto = reactive(new Map<number, string>());
const busy = computed(() => !!item.value && !!props.saving?.has(item.value.key));
const notSaved = computed(() => (item.value ? props.failed?.get(item.value.key) : undefined));
function openFix() {
  if (item.value) props.failed?.delete(item.value.key);
  fixing.value = true;
}

async function fetchOne(id: number) {
  if (loaded.has(id) || noPhoto.has(id)) return;
  try {
    const u = await urls.get(id, 'full');
    if (!near(id)) urls.drop(u);
    else loaded.set(id, u);
  } catch (e) {
    if (String((e as Error)?.message) === 'Canceled') return;
    noPhoto.set(id, e instanceof PhotoUnavailable || !isConnectionFailure(e) ? 'Photo not available' : 'No connection: photos need a connection to your server.');
  }
}
const nearIds = () => [index.value, index.value + 1, index.value - 1].map((i) => props.items[i]?.id).filter((x): x is number => x != null);
const near = (id: number) => nearIds().includes(id);

function show() {
  for (const [id, u] of [...loaded]) if (!near(id)) (urls.drop(u), loaded.delete(id));
  for (const id of nearIds()) void fetchOne(id);
}
watch(index, () => {
  reset();
  show();
  closeFix();
});

function go(d: number) {
  const i = index.value + d;
  if (i >= 0 && i < props.items.length) index.value = i;
}
function retry() {
  if (item.value) noPhoto.delete(item.value.id);
  show();
}

// ---- zoom and pan
const z = reactive({ s: 1, x: 0, y: 0 });
function reset() {
  z.s = 1;
  z.x = 0;
  z.y = 0;
}
const pts = new Map<number, { x: number; y: number }>();
let pinch: { d: number; s: number } | null = null;
let drag: { x: number; y: number; zx: number; zy: number; moved: boolean } | null = null;
let lastTap = 0;
const dist = () => {
  const [a, b] = [...pts.values()];
  return Math.hypot(a.x - b.x, a.y - b.y) || 1;
};
function down(e: PointerEvent) {
  (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 2) {
    pinch = { d: dist(), s: z.s };
    drag = null;
  } else if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y, moved: false };
}
function move(e: PointerEvent) {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pts.size >= 2) {
    z.s = Math.min(5, Math.max(1, (pinch.s * dist()) / pinch.d));
    if (z.s === 1) (z.x = 0), (z.y = 0);
  } else if (drag) {
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) drag.moved = true;
    if (z.s > 1) (z.x = drag.zx + dx), (z.y = drag.zy + dy);
  }
}
function up(e: PointerEvent) {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  if (pinch) {
    if (pts.size < 2) pinch = null;
    drag = null;
    return;
  }
  const d = drag;
  drag = null;
  if (!d) return;
  const dx = e.clientX - d.x,
    dy = e.clientY - d.y;
  if (z.s === 1 && Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) return go(dx < 0 ? 1 : -1);
  if (!d.moved) {
    const now = Date.now();
    if (now - lastTap < 300) {
      if (z.s > 1) reset();
      else z.s = 2.5;
      lastTap = 0;
    } else lastTap = now;
  }
}
function wheel(e: WheelEvent) {
  z.s = Math.min(5, Math.max(1, z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  if (z.s === 1) (z.x = 0), (z.y = 0);
}
const transform = computed(() => `translate(${z.x}px, ${z.y}px) scale(${z.s})`);

function key(e: KeyboardEvent) {
  if (e.key === 'ArrowRight') go(1);
  else if (e.key === 'ArrowLeft') go(-1);
  else if (e.key === 'Escape') leave();
}
let back: { unregister: () => void } | null = null;
onMounted(() => {
  show();
  window.addEventListener('keydown', key);
  const b = useBackButton?.(200, leave) as unknown;
  back = b && typeof (b as any).unregister === 'function' ? (b as any) : null;
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', key);
  back?.unregister();
  urls.clear();
  loaded.clear();
});
defineExpose({ urls });
</script>

<template>
  <Teleport to="body">
    <div class="viewer" role="dialog" aria-modal="true" aria-label="Photo" data-test="viewer">
      <div
        class="stage"
        :class="{ fixing: fixing || offering }"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
        @wheel.prevent="wheel"
        @contextmenu="guest && $event.preventDefault()"
      >
        <img
          v-if="item && loaded.get(item.id)"
          :src="loaded.get(item.id)"
          :style="{ transform }"
          alt=""
          draggable="false"
          data-test="viewer-img"
        />
        <div v-else-if="item && noPhoto.get(item.id)" class="msg">
          <MdiIcon name="image-off-outline" :size="36" color="#bbb" />
          <span>{{ noPhoto.get(item.id) }}</span>
          <button type="button" class="retry" @click.stop="retry">Try again</button>
        </div>
        <div v-else class="msg"><span class="spinner" aria-hidden="true" /> Loading photo…</div>
      </div>
      <div class="top">
        <span class="count">{{ index + 1 }} / {{ items.length }}</span>
        <button type="button" class="x" aria-label="Close" data-test="viewer-close" @click="emit('close')"><MdiIcon name="close" :size="26" color="#fff" /></button>
      </div>
      <button v-if="index > 0 && !fixing && !offering" type="button" class="nav prev" aria-label="Previous photo" @click="go(-1)"><MdiIcon name="chevron-left" :size="30" color="#fff" /></button>
      <button v-if="index < items.length - 1 && !fixing && !offering" type="button" class="nav next" aria-label="Next photo" data-test="viewer-next" @click="go(1)">
        <MdiIcon name="chevron-right" :size="30" color="#fff" />
      </button>
      <div v-if="!fixing && !offering" class="cap">
        {{ item?.caption }}<span class="hint"> · pinch to zoom, swipe for more</span>
        <div v-if="notSaved" class="notsaved" role="alert" data-test="viewer-failed">
          {{ notSaved.text }}
          <button type="button" class="wrong" data-test="viewer-retry" @click="notSaved.retry()">Try again</button>
        </div>
        <div class="acts">
          <button v-if="item?.fix && !guest" type="button" class="wrong" data-test="viewer-wrong" :disabled="busy" @click="openFix">
            <span v-if="busy" class="spinner mini" role="status" aria-label="Saving the fix" data-test="viewer-saving" />Wrong animal?
          </button>
          <button v-if="day" type="button" class="wrong" data-test="viewer-day" @click="emit('day', day)">Show this day</button>
          <a v-if="canSave && item && loaded.get(item.id)" class="wrong" :href="loaded.get(item.id)" :download="fileName" data-test="viewer-download">Download</a>
        </div>
      </div>
      <div v-if="offering" class="fixwrap" data-test="viewer-same">
        <SameOfferPanel :offer="offering" @close="emit('offerClose')" @clear="(xs) => emit('clear', xs)" />
      </div>
      <div v-if="fixing && item?.fix" class="fixwrap" data-test="viewer-fix">
        <FixAnimalSheet
          :key="item.key"
          :target="item.fix.target"
          :from="item.fix.from"
          :was="item.fix.was"
          what="This photo"
          @close="closeFix"
          @pick="picked"
        />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.viewer {
  position: fixed;
  inset: 0;
  z-index: 20000;
  background: #000;
  color: #eee;
  -webkit-touch-callout: none;
  user-select: none;
}
.stage {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  touch-action: none;
}
.stage img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transform-origin: center center;
  will-change: transform;
}
.msg {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  font-size: 14px;
  color: #ccc;
}
.retry {
  border: 1px solid #666;
  background: transparent;
  color: #fff;
  border-radius: 16px;
  padding: 6px 14px;
  font: inherit;
}
.spinner {
  width: 22px;
  height: 22px;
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
.top {
  position: absolute;
  top: calc(env(safe-area-inset-top) + 10px);
  left: 12px;
  right: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
}
.count {
  font-size: 13px;
  background: rgba(0, 0, 0, 0.5);
  padding: 3px 9px;
  border-radius: 12px;
}
.x,
.nav {
  pointer-events: auto;
  border: 0;
  background: rgba(0, 0, 0, 0.5);
  border-radius: 22px;
  padding: 6px;
  display: flex;
}
.nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
}
.prev {
  left: 8px;
}
.next {
  right: 8px;
}
.cap {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 10px 14px calc(env(safe-area-inset-bottom) + 14px);
  font-size: 13px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
  pointer-events: none;
}
.hint {
  color: #aaa;
}
.stage.fixing {
  bottom: 58%;
}
.wrong {
  pointer-events: auto;
  display: block;
  margin-top: 8px;
  min-height: 44px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font: inherit;
  font-size: 15px;
  font-weight: 600;
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 10px;
}
a.wrong {
  display: flex;
  align-items: center;
  text-decoration: none;
}
.notsaved {
  margin-top: 8px;
  padding-left: 8px;
  border-left: 3px solid var(--ch-danger);
}
.spinner.mini {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 6px;
  vertical-align: -1px;
}
.fixwrap {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  top: 42%;
  overflow-y: auto;
  padding: 8px 8px calc(env(safe-area-inset-bottom) + 8px);
  background: #000;
  user-select: text;
}
</style>
