<script setup lang="ts">
/**
 * Teach, in the new pages: tap what each animal is (deer first, the ones the server is least sure of), then train on
 * the server. One photo at a time with all its animals in view: the outlined one is asked about, then the next one in
 * the same photo. A label is saved at once; Undo takes the last answer back, also into the photo before. An animal is
 * asked about only once its picture is on screen: a photo that can't be opened is passed over with nothing saved, and
 * isn't offered again on this visit. The pictures come from your own photos and stay on this server. An older server
 * sends no places for the animals: then it's one close-up at a time. Missing models are named, with a button to get them.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiEmpty from '../../components/ui/UiEmpty.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { openImageZoom, type ImageZoom } from '../../lib/imageZoom.js';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import { plural } from '../camtools';
import { advice, barWidth, BUTTONS, createTeachClient, headLine, nameOf, otherCounts, type Crop, type Teach } from '../teach';
import { arrange, closeUp, drawn, hit, nextOf, outline, touching, whenOf, type Area, type Item } from '../teachPhoto';

/** Photos asked for at once; as many in a row that can't be opened, and it stops and says so. */
const BATCH = 6;
/** A photo on screen or ready. crop: the one the server asked about; n: its animals; area: what the picture shows. */
type Photo = { crop: Crop; items: Item[]; n: number; url: string; area: Area | null; ratio: number; cur: Item | null };
type Got = { photo: Photo } | { why: 'gone' | 'closed' } | { why: 'error'; e: unknown };
/** What Undo takes back: an answer (what it was before), or Next photo. */
type Step = { photo: Photo; it: Item; label: string; done: boolean; next?: boolean };

const router = useIonRouter();
const api = createTeachClient(origin());
const t = ref<Teach | null>(null);
const p = shallowRef<Photo | null>(null);
/** Its picture is on screen: until then there is nothing to judge, and the answers stay off. */
const seen = ref(false);
const loadingPhoto = ref(false);
const stopped = ref('');
/** Stays as it is while the next photo loads. */
const question = ref('What is this animal?');
const error = ref('');
const noModels = ref(false);
const note = ref('');
const saving = ref('');
const training = ref(false);
const asking = ref(false);
const other = ref('');
const last = ref<Step[]>([]);
let queue: Crop[] = [];
let ready = new Map<number, Promise<Got>>();
/** The photos this visit is done with or passed over, and the ones that couldn't be opened. */
const passed = new Set<number>();
const failed = new Set<number>();
let inARow = 0;
let older = false;
let turn = 0;
let onItsWay: Crop | null = null;
const urls = new Set<string>();
let open = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const BARS = [
  { key: 'buck', label: 'Bucks' },
  { key: 'doe', label: 'Does' },
  { key: 'fawn', label: 'Fawns' },
];
const others = computed(() => (t.value ? otherCounts(t.value) : ''));
const cur = computed(() => p.value?.cur ?? null);
const canAnswer = computed(() => !!cur.value && seen.value);
const boxes = computed(() => (p.value?.area && seen.value ? drawn(p.value.items, p.value.cur) : []));
/** The asked animal close up, when it's small in the photo; nearOk: its picture is in (no picture, no close-up). */
const near = computed(() => {
  const c = cur.value,
    a = p.value?.area;
  const at = c?.box && a && seen.value ? closeUp(c.box, a) : null;
  return at && { id: c!.id, url: api.nearUrl(c!.id), style: { [at.side]: '4px', width: `${(100 * at.wide).toFixed(2)}%` } };
});
const nearOk = ref(0);
const which = computed(() => (cur.value && p.value!.n > 1 ? `Animal ${cur.value.k} of ${p.value!.n} in this photo` : ''));
const said = (label: string) => (label === 'skip' ? 'Skipped' : nameOf(label));

function fail(e: unknown) {
  if (e instanceof HttpError && e.status === 409) noModels.value = true;
  else error.value = explainError(e);
}

// ---- getting photos
/** A photo by its number; an older server's crops by their own (it asks about one animal at a time). */
const idOf = (c: Crop) => (c.photo && !older ? c.photo : -c.id);
const out = (c: Crop) => passed.has(idOf(c)) || failed.has(idOf(c));
/** Its boxes, or null when they can't be told: then the server's own outlined close-up of the one animal is used. */
async function boxesOf(c: Crop) {
  if (!c.photo || older) return null;
  try {
    const r = await api.boxes(c.photo);
    if (r.asked && !r.boxes.length) older = true;
    return r.asked && !r.boxes.length ? null : r.boxes;
  } catch (e) {
    if (e instanceof HttpError && ![401, 403, 409].includes(e.status)) return e.status === 404 ? [] : null;
    throw e;
  }
}
async function get(c: Crop): Promise<Got> {
  try {
    const found = await boxesOf(c);
    if (found && !found.length) return { why: 'gone' };
    let { items, n } = found ? arrange(found, c.id) : { items: [], n: 0 };
    let pic = items.length ? await api.picture(items[0].id, true) : null;
    if (!pic?.area) {
      pic = await api.picture(c.id, false);
      items = [{ ...c, box: null, same: [], done: false, k: 1 }];
      n = 1;
    }
    const url = URL.createObjectURL(pic.blob);
    urls.add(url);
    return { photo: reactive({ crop: c, items, n, url, area: items[0].box ? pic.area : null, ratio: 0, cur: null }) };
  } catch (e) {
    // 404: no such animal any more; 5xx: this photo can't be opened; anything else isn't about this photo
    if (e instanceof HttpError && e.status === 404) return { why: 'gone' };
    if (e instanceof HttpError && e.status >= 500) return { why: 'closed' };
    return { why: 'error', e };
  }
}
const ask = (c: Crop) => {
  const had = ready.get(c.id);
  if (had) return had;
  const g = get(c);
  ready.set(c.id, g);
  return g;
};
async function fill() {
  if (queue.length) return;
  const skip = [...passed, ...failed];
  // an older server can't leave photos out: ask for as many more
  const list = await api.next(Math.min(48, BATCH + (older ? skip.length : 0)), skip.filter((x) => x > 0));
  if (!queue.length) queue = list.filter((c) => !out(c) && !(p.value && idOf(p.value.crop) === idOf(c)));
}
/** The photo after this one, ahead of time: an answer then shows it at once. */
const ahead = () =>
  void fill()
    .then(() => (open && queue[0] ? ask(queue[0]) : undefined))
    .catch(() => undefined); // asked again when it's needed
/** Pictures no longer needed: not on screen, not ahead, not one Undo can go back to. */
async function tidy() {
  const keep = new Set([p.value?.url, ...last.value.map((x) => x.photo.url)]);
  for (const g of ready.values()) keep.add(await g.then((r) => ('photo' in r ? r.photo.url : undefined)));
  if (p.value) keep.add(p.value.url);
  for (const u of urls) if (!keep.has(u)) (urls.delete(u), URL.revokeObjectURL(u));
}
function put(photo: Photo, it: Item) {
  if (photo !== p.value) seen.value = false;
  photo.cur = it;
  p.value = photo;
  question.value = photo.area ? 'What is the outlined animal?' : 'What is this animal?';
  loadingPhoto.value = false;
  stopped.value = '';
}
function stop(why: string) {
  loadingPhoto.value = false;
  stopped.value = why;
}
/** On to the next photo that can be shown. One that can't is left out for this visit, with nothing saved for it. */
async function step() {
  const my = ++turn;
  p.value = null;
  seen.value = false;
  stopped.value = '';
  loadingPhoto.value = true;
  try {
    for (;;) {
      await fill();
      if (my !== turn) return;
      const c = queue.shift();
      if (!c) return stop(failed.size ? 'The photos that are left can’t be opened right now. Nothing was saved for them.' : '');
      if (out(c)) continue;
      onItsWay = c;
      const g = await ask(c);
      if (my !== turn) return;
      onItsWay = null;
      ready.delete(c.id);
      if ('photo' in g) {
        const first = nextOf(g.photo.items);
        if (first) return put(g.photo, first);
        passed.add(idOf(c));
      } else if (g.why === 'error') {
        queue.unshift(c);
        throw g.e;
      } else if (g.why === 'gone') passed.add(idOf(c));
      else if (cantOpen(c)) return;
    }
  } catch (e) {
    if (my !== turn) return;
    if (e instanceof HttpError && e.status === 409) return void (noModels.value = true);
    stop(explainError(e));
  }
}
/** Counts a photo that can't be opened; true: that was the last straw, and it has said so. */
function cantOpen(c: Crop): boolean {
  failed.add(idOf(c));
  if (++inARow < BATCH) return false;
  stop('Your photos can’t be opened right now. Nothing was saved for them.');
  return true;
}
function shown(e: Event) {
  const im = e.target as HTMLImageElement;
  if (!p.value) return;
  p.value.ratio = im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : 4 / 3;
  seen.value = true;
  changed = performance.now();
  inARow = 0;
  void tidy();
  ahead();
}
/** What came isn't a picture after all. */
function broken() {
  const c = p.value?.crop;
  if (!c) return;
  p.value = null;
  if (!cantOpen(c)) void step();
}
function again() {
  failed.clear();
  inARow = 0;
  queue = [];
  ready = new Map();
  void step();
}

function watchTraining() {
  clearTimeout(timer);
  if (!open || !t.value?.relabeling) return;
  timer = setTimeout(async () => {
    try {
      t.value = await api.get();
    } catch {
      // the next look tries again
    }
    watchTraining();
  }, 3000);
}
function forget() {
  turn++;
  viewer?.close();
  p.value = null;
  onItsWay = null;
  queue = [];
  ready = new Map();
  last.value = [];
  passed.clear();
  failed.clear();
  inARow = 0;
  for (const u of urls) URL.revokeObjectURL(u);
  urls.clear();
}
async function load() {
  error.value = '';
  noModels.value = false;
  note.value = '';
  forget();
  try {
    t.value = await api.get();
    watchTraining();
    if (open) await step();
  } catch (e) {
    fail(e);
  }
}
onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  clearTimeout(timer);
  asking.value = false;
  forget();
});
onBeforeUnmount(forget);

// ---- what the owner taps
/** When the question moved on to another animal. A double tap answers once: its second tap comes when the next animal is
 *  already asked about (the keyboard has detail 0). */
let changed = 0;
const DOUBLE = 350;
function once(e: MouseEvent) {
  if (e.detail > 0 && performance.now() - changed < DOUBLE) e.stopPropagation();
}
/** The next animal of this photo, else the next photo. */
function advance() {
  const n = p.value && nextOf(p.value.items);
  if (n) {
    p.value!.cur = n;
    changed = performance.now();
  } else leavePhoto();
}
function leavePhoto() {
  if (p.value) passed.add(idOf(p.value.crop));
  void step();
}
const remember = (s: Step) => (last.value = [...last.value, s].slice(-40));

// the keyboard stays on the button pressed: a button that is off for a moment (saving, the next photo) loses it
let pressed = '';
watch([canAnswer, saving], async () => {
  if (!pressed || !canAnswer.value || saving.value) return;
  const k = pressed;
  pressed = '';
  await nextTick();
  if (!document.activeElement || document.activeElement === document.body) card.value?.querySelector<HTMLElement>(`[data-test="teach-${k}"]`)?.focus({ preventScroll: true });
});
const card = ref<HTMLElement | null>(null);

/** A tap on a label: saved at once (a small spinner on that button), then the next animal. */
async function tap(label: string) {
  const photo = p.value,
    it = cur.value;
  if (!photo || !it || !canAnswer.value || saving.value || !label) return;
  saving.value = pressed = label;
  note.value = '';
  try {
    t.value = await api.label(it.id, label);
    if (photo !== p.value) return;
    remember({ photo, it, label: it.label, done: it.done });
    it.label = label;
    it.done = true;
    advance();
  } catch (e) {
    if (photo !== p.value) return;
    if (e instanceof HttpError && e.status === 404) {
      note.value = 'That animal isn’t in the photo’s list any more, so nothing was saved. On to the next one.';
      photo.items = photo.items.filter((c) => c !== it);
      advance();
    } else note.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = '';
    other.value = '';
  }
}
function nextPhoto() {
  if (!p.value || !cur.value || saving.value) return;
  note.value = '';
  remember({ photo: p.value, it: cur.value, label: '', done: false, next: true });
  leavePhoto();
}
async function undo() {
  const x = last.value[last.value.length - 1];
  if (!x || saving.value) return;
  saving.value = 'undo';
  note.value = '';
  try {
    if (!x.next) t.value = x.done && x.label ? await api.label(x.it.id, x.label) : await api.unlabel(x.it.id);
  } catch (e) {
    // gone with the photo's old boxes: nothing left to take back
    if (e instanceof HttpError && e.status === 404) last.value = last.value.filter((s) => s !== x);
    note.value = `Not undone. ${explainError(e)}`;
    saving.value = '';
    return;
  }
  saving.value = '';
  if (!last.value.includes(x)) return; // the page was left meanwhile
  last.value = last.value.filter((s) => s !== x);
  if (!x.next) {
    x.it.label = x.label;
    x.it.done = x.done;
  }
  if (x.photo !== p.value) {
    // back to the photo before: the one shown now, or on its way, comes after it
    turn++;
    const now = p.value;
    if (now) {
      queue.unshift(now.crop);
      ready.set(now.crop.id, Promise.resolve({ photo: now }));
    } else if (onItsWay) queue.unshift(onItsWay);
    onItsWay = null;
    passed.delete(idOf(x.photo.crop));
  }
  put(x.photo, x.it);
}

// ---- the picture
/** A tap on the picture: another animal is asked about next; anywhere else shows the whole photo. */
function onPicture(e: MouseEvent) {
  const photo = p.value;
  if (!photo || !seen.value) return;
  // Enter or Space on it: the whole photo (each animal is a button of its own)
  if (e.detail !== 0 && photo.area) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const c = hit(boxes.value, photo.area, e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    if (c && c !== photo.cur) return pick(c);
  }
  whole(photo);
}
function pick(c: Item) {
  if (saving.value || !p.value) return;
  note.value = '';
  p.value.cur = c;
}
let viewer: ImageZoom | null = null;
/** The whole photo, large, to zoom in: it opens on the picture that's here, and the whole one takes its place. */
function whole(photo: Photo, close = false) {
  viewer?.close();
  const id = photo.cur?.id ?? photo.crop.id;
  const v = openImageZoom(close ? api.nearUrl(id) : photo.url, close ? 'The outlined animal, close up' : 'The whole photo', { history: true, onClose: () => (viewer = null) });
  viewer = v;
  const im = new Image();
  im.onload = () => v.isOpen() && v.show(im.src);
  im.onerror = () => v.isOpen() && (note.value = `${close ? 'The close-up' : 'The whole photo'} can’t be opened right now.`);
  im.src = close ? api.nearUrl(id, true) : api.wholeUrl(id);
}

const trainNote = ref('');
async function train() {
  if (training.value) return;
  training.value = true;
  trainNote.value = '';
  try {
    t.value = await api.train();
    trainNote.value = 'Trained. Your photos are being labeled again with what it learned.';
    watchTraining();
  } catch (e) {
    trainNote.value = `Not trained. ${e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}.` : explainError(e)}`;
  } finally {
    training.value = false;
  }
}
async function revert() {
  if (training.value) return;
  training.value = true;
  trainNote.value = '';
  try {
    t.value = await api.revert();
    asking.value = false;
    trainNote.value = 'Back to the built-in list. Your labels are kept.';
    // the guesses change with it: the photos not shown yet are asked for again
    queue = [];
    ready = new Map();
    ahead();
    watchTraining();
  } catch (e) {
    trainNote.value = `Not changed. ${explainError(e)}`;
  } finally {
    training.value = false;
  }
}
</script>

<template>
  <AppPage title="Teach">
    <UiEmpty v-if="noModels" icon="paw" title="The animal models aren’t installed" body="Teach needs the models that spot animals and tell species apart. It’s a one-time download." data-test="teach-nomodels">
      <UiButton title="Detection models" data-test="teach-models" @click="router.push('/settings/models')" />
    </UiEmpty>
    <p v-if="error" class="err" role="alert" data-test="teach-error">{{ error }}</p>
    <UiCols v-if="t && !noModels">
      <UiSection :title="p || loadingPhoto ? question : stopped ? 'Photos can’t be shown' : 'Nothing to label right now'">
        <div v-if="p || loadingPhoto" ref="card" class="block">
          <div class="pic" :style="{ '--ratio': p?.ratio || 4 / 3 }">
            <div v-if="p" class="shot" :class="{ seen }" @click="onPicture">
              <button type="button" class="open" aria-label="See the whole photo" data-test="teach-whole">
                <img :key="p.url" :src="p.url" alt="Photo from your camera" draggable="false" data-test="teach-crop" @load="shown" @error="broken" />
              </button>
              <template v-for="b in boxes" :key="b.id">
                <span v-if="b === cur" class="box on" :style="outline(b.box!, p.area!)" data-test="teach-asked" />
                <button
                  v-else
                  type="button"
                  class="box"
                  :style="outline(b.box!, p.area!)"
                  :aria-label="b.done ? `Animal ${b.k}: ${said(b.label)}. Change it` : `Ask about animal ${b.k}`"
                  :data-test="`teach-box-${b.k}`"
                  @click="$event.detail === 0 && ($event.stopPropagation(), pick(b))"
                >
                  <span v-if="b.done" class="ans">✓{{ cur?.box && touching(b.box!, cur.box) ? '' : ` ${said(b.label)}` }}</span>
                </button>
              </template>
              <button v-if="near" v-show="nearOk === near.id" :key="near.id" type="button" class="near" :style="near.style" aria-label="Close-up of the outlined animal. See it large" data-test="teach-near" @click.stop="whole(p, true)">
                <img :src="near.url" alt="" draggable="false" @load="nearOk = near.id" @error="nearOk = 0" />
              </button>
            </div>
            <span v-if="!seen" class="wait" role="status" data-test="teach-loading"><span class="spin" aria-hidden="true" /> Loading the photo…</span>
          </div>
          <div class="about">
            <p class="which" aria-live="polite" data-test="teach-which">{{ which }}</p>
            <p v-if="cur" class="hint" data-test="teach-guess">
              <template v-if="cur.label">You labeled it: {{ nameOf(cur.label) }} · </template>Its guess: {{ cur.guess === 'deer' ? 'Deer' : nameOf(cur.guess) || 'none' }}<template v-if="cur.sure !== null"> ({{ cur.sure }}%)</template><template v-if="cur.camera"> · {{ cur.camera }}</template><template v-if="whenOf(cur.ts)"> · {{ whenOf(cur.ts) }}</template>
            </p>
            <p class="hint" data-test="teach-tip">{{ which ? 'Tap another animal to name it next, or the photo to see all of it.' : 'Tap the photo to see all of it.' }}</p>
          </div>
          <div class="grid" @click.capture="once">
            <UiButton v-for="k in BUTTONS" :key="k" :title="nameOf(k)" :kind="k === 'skip' ? 'ghost' : 'secondary'" :loading="saving === k" :disabled="!canAnswer || (!!saving && saving !== k)" :data-test="`teach-${k}`" @click="tap(k)" />
            <UiButton v-if="p && p.n > 1" title="Next photo" kind="ghost" :disabled="!canAnswer || !!saving" data-test="teach-next" @click="nextPhoto" />
          </div>
          <div class="line">
            <select v-if="t.species.length" v-model="other" class="pick" aria-label="Another animal" :disabled="!canAnswer || !!saving" data-test="teach-other" @change="tap(other)">
              <option value="">Another animal…</option>
              <option v-for="s in t.species" :key="s" :value="s">{{ nameOf(s) }}</option>
            </select>
            <span class="grow" />
            <UiButton title="Undo" kind="ghost" icon="undo" :disabled="!last.length || (!!saving && saving !== 'undo')" :loading="saving === 'undo'" data-test="teach-undo" @click="undo" />
          </div>
          <p v-if="note" class="bad" role="alert" data-test="teach-note">{{ note }}</p>
          <p class="hint tip">Not sure? Tap <b>Deer, can’t tell</b> or <b>Skip</b>: a wrong label hurts more than a missing one.</p>
        </div>
        <div v-else class="block">
          <template v-if="stopped">
            <p class="say" role="alert" data-test="teach-stopped">{{ stopped }}</p>
            <div class="btns"><UiButton title="Try again" kind="secondary" icon="refresh" data-test="teach-again" @click="again" /></div>
          </template>
          <p v-else class="say" data-test="teach-none">{{ t.prepared ? 'Nothing left to label right now. New photos add more.' : 'Nothing to label yet: animals show here once your photos have been checked.' }}{{ t.toPrepare ? ` ${t.toPrepare.toLocaleString('en-US')} older photos are still being prepared.` : '' }}</p>
          <p v-if="note" class="bad" role="alert" data-test="teach-note">{{ note }}</p>
          <div v-if="last.length" class="line">
            <span class="grow" />
            <UiButton title="Undo" kind="ghost" icon="undo" :loading="saving === 'undo'" data-test="teach-undo" @click="undo" />
          </div>
        </div>
        <p v-if="t.off.length" class="pad hint">Not in the list (turned off in <a href="/next/settings/animals" @click.prevent="router.push('/settings/animals')">Animals</a>): {{ t.off.map(nameOf).join(', ') }}</p>
      </UiSection>

      <template #more>
        <UiSection title="Labeled so far">
          <div v-for="b in BARS" :key="b.key" class="count" :data-test="`teach-count-${b.key}`">
            <span class="what">{{ b.label }}</span>
            <span class="bar" aria-hidden="true"><i :style="{ width: `${barWidth(t, b.key)}%` }" /></span>
            <b>{{ (t.counts[b.key] ?? 0).toLocaleString('en-US') }}</b>
          </div>
          <p class="pad hint" data-test="teach-advice">
            <b>{{ t.need }} of each to start, {{ t.good }}+ for good results.</b> {{ advice(t) }}<template v-if="others"> Also labeled: {{ others }}.</template>
          </p>
        </UiSection>

        <UiSection title="Train">
          <div class="block">
            <p class="say" data-test="teach-head">{{ headLine(t) }}</p>
            <p v-if="t.taught?.summary" class="hint">Last training: {{ t.taught.summary }}</p>
            <p v-if="t.relabeling" class="hint" role="status" data-test="teach-relabeling"><span class="spin" aria-hidden="true" /> Labeling your photos again…</p>
            <p v-else-if="t.relabeled" class="hint">Labeled again: {{ plural(t.relabeled.changed, 'animal') }} changed, in {{ plural(t.relabeled.photos, 'photo') }}.</p>
            <div v-if="asking" class="ask" data-test="teach-ask">
              <p>Go back to the built-in list? Your labels stay, so you can train again later.</p>
              <div class="btns">
                <UiButton title="Go back" kind="danger" :loading="training" data-test="teach-revert-yes" @click="revert" />
                <UiButton title="Cancel" kind="ghost" data-test="teach-revert-no" @click="asking = false" />
              </div>
            </div>
            <div v-else class="btns">
              <UiButton title="Train now" :disabled="!t.canTrain" :loading="training" data-test="teach-train" @click="train" />
              <UiButton v-if="t.taught" title="Undo training" kind="ghost" :disabled="training" data-test="teach-revert" @click="asking = true" />
            </div>
            <p v-if="!t.canTrain" class="hint">Train now works once two kinds have at least {{ t.min }} labels each.</p>
            <p v-if="trainNote" class="say after" role="status" data-test="teach-train-note">{{ trainNote }}</p>
          </div>
        </UiSection>
      </template>
    </UiCols>
    <p v-if="t && !noModels" class="foot">Training runs on this server in a few seconds; then every photo is labeled again and the forecast is counted again. Your labels never leave this server. Hunting decisions are yours: this only sorts photos.</p>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.count {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 15px;
}
.what {
  width: 56px;
  flex: none;
}
.bar {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: var(--ch-soft);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--ch-brand);
}
.count b {
  min-width: 34px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.pad {
  margin: 0;
  padding: 10px 14px;
}
.hint {
  font-size: 12px;
  color: var(--ch-sub);
}
.block {
  padding: 12px 14px;
}
.block .hint {
  margin: 8px 0 0;
}
/* the picture's place: always the same height, so the buttons under it never move; the picture in it whole */
.pic {
  position: relative;
  container-type: size;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 58vh;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 8px;
  background: var(--ch-soft);
}
.shot {
  position: relative;
  width: min(100cqw, 100cqh * var(--ratio));
  aspect-ratio: var(--ratio);
  opacity: 0;
}
.shot.seen {
  opacity: 1;
}
.open {
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: none;
  cursor: zoom-in;
}
.open img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.open:focus-visible,
.box:focus-visible {
  outline: 3px solid #fff;
  outline-offset: -3px;
}
/* light lines with a dark edge: they show on snow and at night */
.box {
  position: absolute;
  min-width: 12px;
  min-height: 12px;
  padding: 0;
  border: 1.5px solid rgba(255, 255, 255, 0.6);
  border-radius: 6px;
  background: none;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45);
  color: #fff;
  font: inherit;
  cursor: pointer;
}
.box.on {
  z-index: 1;
  border: 3px solid #ffd24a;
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.7), inset 0 0 0 1px rgba(0, 0, 0, 0.5);
  pointer-events: none;
}
/* the outlined animal close up, when it's small in the photo: the same yellow, on the side away from it */
.near {
  position: absolute;
  top: 4px;
  z-index: 2;
  padding: 0;
  aspect-ratio: 1;
  max-height: calc(100% - 8px);
  overflow: hidden;
  border: 3px solid #ffd24a;
  border-radius: 6px;
  background: #111;
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.7);
  cursor: zoom-in;
}
.near img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.near:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 1px;
}
.ans {
  position: absolute;
  left: 0;
  bottom: 0; /* not over a head */
  max-width: max(100%, 24px);
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 1px 6px;
  border-radius: 0 6px 0 4px;
  background: rgba(0, 0, 0, 0.75);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.wait {
  position: absolute;
  font-size: 14px;
  color: var(--ch-sub);
}
.about {
  min-height: 4.7em;
  margin: 8px 0 12px;
  font-size: 14px;
}
.about .hint {
  margin: 2px 0 0;
}
.which {
  margin: 0;
  font-weight: 600;
}
.which:empty {
  display: none;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.6em), 1fr));
  gap: 10px;
}
.tip {
  margin-top: 12px !important;
}
/* a phone: the picture and the answers on one screen */
@media (max-width: 600px) {
  .pic {
    max-height: 36vh;
  }
  .about {
    min-height: 7em;
  }
  .grid {
    gap: 8px;
  }
}
.line {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
.pick {
  min-width: 0;
  max-width: 60%;
  padding: 8px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.grow {
  flex: 1;
}
.say {
  margin: 0;
  font-size: 14px;
}
.say.after {
  margin-top: 12px;
}
.bad {
  margin: 12px 0 0;
  font-size: 14px;
  color: var(--ch-danger);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.ask {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  font-size: 14px;
}
.ask p {
  margin: 0;
}
.foot {
  margin: 10px 20px 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.spin {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 4px;
  vertical-align: -1px;
  border-radius: 50%;
  border: 2px solid var(--ch-line);
  border-top-color: var(--ch-brand);
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
