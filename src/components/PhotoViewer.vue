<script setup lang="ts">
// Full-screen photo viewer for the Season log: pinch or double-tap to zoom, drag to look around, Back or × to close.
// It opens on a visit's best photo. Swiping, the arrows and the strip of small pictures go through that visit's photos
// only, oldest first ("Photo 2 of 5"); the next visit in the list is a button of its own at the top ("Visit 3 of 24"),
// so it's always clear which of the two a step is. The visit's list is asked for when it's opened. A server too old to
// say how many photos a visit has (no visit on the items), and plain lists of photos: swiping goes through the items. Photos are fetched with the key in a header into memory only, the
// one on screen and its neighbors; every other object URL is revoked as you move on, and all of them on close.
// No save or share button: a share key's photos are for viewing only (the server's rule); on the server's own pages
// the owner has Download, as on its older pages. For the owner, a photo
// from a Season log card has "Wrong animal?", for the photo on screen only: the picker (FixAnimalSheet) opens in the lower part of the viewer,
// with the photo still above it; picking closes it, and so do Back, Esc, a swipe or its ✕ Close. The viewer stays on that photo.
import { useBackButton } from '@ionic/vue';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import MdiIcon from './ui/MdiIcon.vue';
import { isConnectionFailure } from '../lib/forecastServer';
import { fmtClock, fmtDay, PhotoUnavailable, PhotoUrls } from '../lib/serverPhotos';
import FixAnimalSheet from './FixAnimalSheet.vue';
import VisitStrip from './VisitStrip.vue';
import { cardPhoto, getVisitPhotos, groupLabels, photoWords, type CardVisit } from '../lib/visitPhotos';
import SameOfferPanel from './SameOffer.vue';
import { useDialogFocus } from '../composables/dialogFocus';
import type { SameOffer, SamePhoto } from '../lib/sameThing';
import type { FixFailure } from '../composables/seasonFixes';
import type { FixPick, FixPlace, FixTarget } from '../lib/fixAnimal';

/**
 * key: its card's. visit: its visit (a newer server): all of its photos can be looked at. fix: for the owner, what "Wrong animal?" fixes (this photo, as the animal it was shown as) and the
 * visit it's from (at).
 */
export type ViewerItem = { id: number; key: string; caption: string; ts?: string; fix?: { target: FixTarget; from: string | null; was: string; at: FixPlace }; visit?: CardVisit };
/**
 * saving, failed: fixes on their way or not saved, by card key. offer: after "Not an animal" on the photo of this key,
 * more photos of the same thing. dayLink: "Show this day" on photos with a time (ts), for the owner.
 */
const props = defineProps<{ items: ViewerItem[]; start: number; guest: boolean; saving?: Map<string, number>; failed?: Map<string, FixFailure>; offer?: { same: SameOffer; key: string; photo?: number } | null; names?: Record<string, string>; cameras?: Record<string, string>; thumbs?: PhotoUrls; dayLink?: boolean }>();
/** fix: picked in "Wrong animal?" for this photo (the screen shows it and saves it; the picker has closed). */
const emit = defineEmits<{ close: []; fix: [item: ViewerItem, p: FixPick, photo?: number]; clear: [xs: SamePhoto[]]; offerClose: []; day: [day: string] }>();
const fixing = ref(false);
// the keyboard starts on Close and stays in the viewer (the page behind is covered; on the card there, Enter would open
// it again), then goes back to the card; Esc is handled by key() below
const box = ref<HTMLElement | null>(null);
useDialogFocus(box, { trap: true, first: () => box.value?.querySelector<HTMLElement>('[data-test="viewer-close"]') });
function closeFix() {
  fixing.value = false;
}
function picked(p: FixPick) {
  const it = item.value;
  closeFix();
  if (it) emit('fix', it, p, photo.value?.id);
}

const index = ref(Math.min(Math.max(0, props.start), Math.max(0, props.items.length - 1)));
const item = computed(() => props.items[index.value]);
// ---- the visit's photos
const visit = computed(() => item.value?.visit);
/** A visit of several photos: swiping goes through them. */
const several = computed(() => (visit.value?.card.photos ?? 1) > 1);
const at = ref(0);
const photo = computed(() => (several.value ? visit.value?.photos?.[at.value] : undefined));
const id = computed(() => photo.value?.id ?? item.value?.id);
const name = (label: string) => props.names?.[label] ?? label.charAt(0).toUpperCase() + label.slice(1);
const words = computed(() => (photo.value ? photoWords(photo.value, name) : ''));
const thumbs = props.thumbs ?? new PhotoUrls(4, 600);
const loadingVisit = ref(false);
/** The visit's photos, once: the one on screen stays on screen, with the others around it. */
async function loadVisit() {
  const v = visit.value,
    keep = id.value;
  if (!v || !several.value || (v.photos && !v.partial)) return;
  loadingVisit.value = true;
  const got = await getVisitPhotos(v.card, v.photos?.[0]).catch(() => []);
  if (v.photos && !v.partial) return; // asked for twice (another visit and back): the first answer is on screen
  const i = got.findIndex((p) => p.id === keep);
  v.partial = i < 0;
  if (i >= 0) v.photos = got;
  else v.photos ??= [cardPhoto(v.card)];
  if (visit.value !== v) return;
  loadingVisit.value = false;
  at.value = Math.max(0, i);
  show();
}
/** "Wrong animal?" for the photo on screen: its own animals, never the rest of the visit. */
const fix = computed(() => {
  const f = item.value?.fix,
    p = photo.value;
  if (!f) return undefined;
  if (!several.value) return { ...f, kinds: null, most: 1 };
  if (!p) return undefined;
  const kinds = p.labels.map((x) => x.label),
    g = visit.value!.card.group;
  const from = kinds.length === 1 ? (groupLabels(g)[0] === kinds[0] && g !== 'deer_all' ? g : kinds[0]) : kinds.length ? g : undefined;
  return {
    target: (p.correction ? { correction_id: p.correction } : { photo_id: p.id, ...(from ? { from } : {}) }) as FixTarget,
    from: kinds.length === 1 ? kinds[0] : null,
    was: `${words.value}${p.ts ? ` · ${fmtClock(p.ts)}` : ''}`,
    kinds: !p.correction && kinds.length > 1 ? kinds : null,
    most: Math.max(1, ...p.labels.map((x) => x.count)),
  };
});
const offering = computed(() => (!fixing.value && item.value && props.offer?.key === item.value.key && (props.offer.photo ?? id.value) === id.value ? props.offer.same : null));
/** Back and Esc close what's open under the photo first, then the viewer. */
const leave = () => (fixing.value ? closeFix() : offering.value ? emit('offerClose') : emit('close'));
/** Download: only on the server's own pages (never in the phone app), and only for the owner. */
const canSave = computed(() => import.meta.env.VITE_SHELL === 'server' && !props.guest);
/** When the photo on screen was taken: its own time in a visit of several. */
const taken = computed(() => photo.value?.ts || item.value?.ts || '');
const fileName = computed(() => `photo-${id.value}${taken.value ? `-${taken.value.slice(0, 16).replace(/[^0-9]/g, '')}` : ''}.jpg`);
const day = computed(() => (props.dayLink && !props.guest && /^\d{4}-\d\d-\d\dT/.test(taken.value) ? taken.value.slice(0, 10) : ''));
const urls = new PhotoUrls(2);
const loaded = reactive(new Map<number, string>());
const noPhoto = reactive(new Map<number, string>());
const busy = computed(() => (photo.value ? !!photo.value.saving : !!item.value && !!props.saving?.has(item.value.key)));
const notSaved = computed(() => {
  const f = item.value ? props.failed?.get(item.value.key) : undefined;
  return f && (f.photo ?? id.value) === id.value ? f : undefined;
});
function openFix() {
  if (item.value) props.failed?.delete(item.value.key);
  fixing.value = true;
}

/** On their way: not asked for twice. */
const asking = new Set<number>();
async function fetchOne(id: number) {
  if (loaded.has(id) || noPhoto.has(id) || asking.has(id)) return;
  asking.add(id);
  try {
    const u = await urls.get(id, 'full');
    if (!near(id)) urls.drop(u);
    else loaded.set(id, u);
  } catch (e) {
    if (String((e as Error)?.message) === 'Canceled') return;
    noPhoto.set(id, e instanceof PhotoUnavailable || !isConnectionFailure(e) ? 'Photo not available' : 'No connection: photos need a connection to your server.');
  } finally {
    asking.delete(id);
  }
}
/** The one on screen, and the next and previous a swipe goes to. */
const nearIds = () => {
  const by = (d: number) => (several.value ? visit.value?.photos?.[at.value + d]?.id : visit.value ? undefined : props.items[index.value + d]?.id);
  return [id.value, by(1), by(-1)].filter((x, i, xs): x is number => x != null && xs.indexOf(x) === i);
};
const near = (id: number) => nearIds().includes(id);

function show() {
  for (const [id, u] of [...loaded]) if (!near(id)) (urls.drop(u), loaded.delete(id));
  for (const id of nearIds()) void fetchOne(id);
}
watch(id, () => {
  reset();
  show();
  closeFix();
});

/** Where a swipe can go: this visit's photos, or (no visit) the list's. */
const steps = computed(() => (several.value ? { i: at.value, n: visit.value?.photos?.length ?? 1 } : visit.value ? { i: 0, n: 1 } : { i: index.value, n: props.items.length }));
function go(d: number) {
  const i = steps.value.i + d;
  if (i < 0 || i >= steps.value.n) return;
  if (several.value) at.value = i;
  else index.value = i;
}
/** Another visit of the list, on its best photo. */
function goVisit(d: number) {
  const it = props.items[index.value + d];
  if (!visit.value || !it) return;
  closeFix();
  loadingVisit.value = false;
  at.value = Math.max(0, it.visit?.photos?.findIndex((p) => p.id === it.id) ?? 0);
  index.value += d;
  void loadVisit();
}
function retry() {
  if (id.value != null) noPhoto.delete(id.value);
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
  // the picker's own keys stay its own (the arrows change "How many at once?")
  if (e.key !== 'Escape' && (e.target as Element | null)?.closest?.('.fixwrap')) return;
  if (e.key === 'ArrowRight') go(1);
  else if (e.key === 'ArrowLeft') go(-1);
  else if (e.key === 'ArrowUp') goVisit(-1);
  else if (e.key === 'ArrowDown') goVisit(1);
  else if (e.key === 'Escape') leave();
}
let back: { unregister: () => void } | null = null;
onMounted(() => {
  show();
  void loadVisit();
  window.addEventListener('keydown', key);
  const b = useBackButton?.(200, leave) as unknown;
  back = b && typeof (b as any).unregister === 'function' ? (b as any) : null;
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', key);
  back?.unregister();
  urls.clear();
  loaded.clear();
  if (!props.thumbs) thumbs.clear();
});
defineExpose({ urls });
</script>

<template>
  <Teleport to="body">
    <div ref="box" class="viewer" role="dialog" aria-modal="true" aria-label="Photo" data-test="viewer">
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
          v-if="id && loaded.get(id)"
          :src="loaded.get(id)"
          :style="{ transform }"
          alt=""
          draggable="false"
          data-test="viewer-img"
        />
        <div v-else-if="id && noPhoto.get(id)" class="msg">
          <MdiIcon name="image-off-outline" :size="36" color="#bbb" />
          <span>{{ noPhoto.get(id) }}</span>
          <button type="button" class="retry" @click.stop="retry">Try again</button>
        </div>
        <div v-else class="msg"><span class="spinner" aria-hidden="true" /> Loading photo…</div>
      </div>
      <div class="top">
        <span v-if="!visit" class="count">{{ index + 1 }} / {{ items.length }}</span>
        <!-- the visits of the list, apart from the photos of this one (swipe, the arrows beside the photo) -->
        <span v-else-if="items.length > 1 && !fixing && !offering" class="visits" role="group" aria-label="Visits" data-test="viewer-visits">
          <button type="button" aria-label="Previous visit in the list" :disabled="index === 0" @click="goVisit(-1)"><MdiIcon name="chevron-left" :size="24" color="#fff" /></button>
          <span>Visit {{ (index + 1).toLocaleString() }} of {{ items.length.toLocaleString() }}</span>
          <button type="button" aria-label="Next visit in the list" data-test="viewer-next-visit" :disabled="index === items.length - 1" @click="goVisit(1)"><MdiIcon name="chevron-right" :size="24" color="#fff" /></button>
        </span>
        <span v-else />
        <button type="button" class="x" aria-label="Close" data-test="viewer-close" @click="emit('close')"><MdiIcon name="close" :size="26" color="#fff" /></button>
      </div>
      <button v-if="steps.i > 0 && !fixing && !offering" type="button" class="nav prev" aria-label="Previous photo" @click="go(-1)"><MdiIcon name="chevron-left" :size="30" color="#fff" /></button>
      <button v-if="steps.i < steps.n - 1 && !fixing && !offering" type="button" class="nav next" aria-label="Next photo" data-test="viewer-next" @click="go(1)">
        <MdiIcon name="chevron-right" :size="30" color="#fff" />
      </button>
      <div v-if="!fixing && !offering" class="cap">
        <template v-if="photo && visit && !visit.partial">
          <b data-test="viewer-count">Photo {{ (at + 1).toLocaleString() }} of {{ steps.n.toLocaleString() }}</b><template v-if="photo.ts"> · {{ fmtClock(photo.ts) }}</template> · <span data-test="viewer-words">{{ words }}</span>
          <div class="hint">{{ photo.ts ? `${fmtDay(photo.ts.slice(0, 10))} · ` : '' }}{{ cameras?.[photo.camera] ?? photo.camera }}</div>
          <VisitStrip :photos="visit.photos!" :at="at" :urls="thumbs" @go="(i) => (at = i)" />
        </template>
        <template v-else>
          {{ photo?.now ? words : item?.caption }}<span class="hint"> · pinch to zoom{{ steps.n > 1 ? ', swipe for more' : '' }}</span>
          <div v-if="loadingVisit" class="others"><span class="spinner mini" aria-hidden="true" />Loading the visit’s {{ visit?.card.photos?.toLocaleString() }} photos…</div>
          <div v-else-if="visit?.partial" class="others" data-test="viewer-partial">
            The visit’s other photos couldn’t be loaded.
            <button type="button" class="wrong" data-test="viewer-visit-retry" @click="loadVisit">Try again</button>
          </div>
        </template>
        <div v-if="notSaved" class="notsaved" role="alert" data-test="viewer-failed">
          {{ notSaved.text }}
          <button type="button" class="wrong" data-test="viewer-retry" @click="notSaved.retry()">Try again</button>
        </div>
        <div class="acts">
          <button v-if="item?.fix && !guest" type="button" class="wrong" data-test="viewer-wrong" :disabled="busy || !fix" @click="openFix">
            <span v-if="busy" class="spinner mini" role="status" aria-label="Saving the fix" data-test="viewer-saving" />Wrong animal?
          </button>
          <button v-if="day" type="button" class="wrong" data-test="viewer-day" @click="emit('day', day)">Show this day</button>
          <a v-if="canSave && id && loaded.get(id)" class="wrong" :href="loaded.get(id)" :download="fileName" data-test="viewer-download">Download</a>
          <span v-if="item?.fix && !guest && several" class="hint" data-test="viewer-only">{{ day || canSave ? 'Wrong animal? changes only this photo' : 'Changes only this photo' }}</span>
        </div>
      </div>
      <div v-if="offering" class="fixwrap" data-test="viewer-same">
        <SameOfferPanel :offer="offering" @close="emit('offerClose')" @clear="(xs) => emit('clear', xs)" />
      </div>
      <div v-if="fixing && item && fix" class="fixwrap" data-test="viewer-fix">
        <FixAnimalSheet
          :key="`${item.key}|${id}`"
          :target="fix.target"
          :from="fix.from"
          :was="fix.was"
          :most="fix.most"
          :kinds="fix.kinds"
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
  background: rgba(0, 0, 0, 0.72);
  padding: 3px 9px;
  border-radius: 12px;
}
.visits {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 14px;
  /* dark enough for the words over a bright photo (4.5:1 on white) */
  background: rgba(0, 0, 0, 0.72);
  border-radius: 22px;
}
.visits button {
  display: flex;
  padding: 8px;
  border: 0;
  background: none;
}
.visits button:disabled {
  opacity: 0.35;
}
.x,
.nav {
  pointer-events: auto;
  border: 0;
  background: rgba(0, 0, 0, 0.72);
  border-radius: 22px;
  padding: 6px;
  display: flex;
}
.nav {
  position: absolute;
  /* beside the middle of the photo, and with large text above the words and buttons at the bottom */
  font-size: 14px;
  top: min(50%, 100% - 16em);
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
  padding: 18px 14px calc(env(safe-area-inset-bottom) + 14px);
  font-size: 13px;
  /* dark before the first line starts: the words read over snow, too */
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.78) 18px);
  pointer-events: none;
}
.hint {
  color: #c4c8c1;
}
.others {
  margin-top: 8px;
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
  align-items: center;
  gap: 0 10px;
}
.acts .hint {
  margin-top: 8px;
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
