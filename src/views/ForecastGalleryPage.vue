<script lang="ts">
import { watch } from 'vue';
import { forecastServer } from '../lib/forecastServer';
import type { GalleryList as List0, GalleryThumbs as Thumbs0 } from '../lib/gallery';
import type { GalleryAnimal } from '../lib/galleryAnimals';
import { closeJob, job, stopJob } from '../lib/galleryOut';

/**
 * What the Gallery had when it was left, in memory only: opened again, it's there at once in the same place, and then
 * brought up to date. For the server and key it came from; another one starts over.
 */
type Kept = { of: string; list: List0; thumbs: Thumbs0; pick: string; animal: string; animals: GalleryAnimal[] | null; at: { key: string; off: number } | null };
let kept: Kept | null = null;
export function forgetGallery() {
  kept?.thumbs.clear();
  kept = null;
}
const keyOf = () => (forecastServer.pairing ? `${forecastServer.pairing.url}|${forecastServer.pairing.token}` : '');
// disconnected, or another server: its photos leave the memory at once
watch(
  keyOf,
  (k) => {
    if (job.state === 'running') stopJob();
    else closeJob();
    if (kept && kept.of !== k) forgetGallery();
  },
  { flush: 'sync' },
);
</script>

<script setup lang="ts">
/**
 * The Gallery: every photo on your server, as a phone's gallery shows them: whole pictures by day, newest first. Tap one
 * to open it (GalleryViewer); hold one, or tap Select, to pick several to save or share (galleryActions). Filter by
 * camera and by animal, go to a date. The Season log is something else: visits, one card each.
 */
import { IonRefresher, IonRefresherContent, onIonViewDidEnter, onIonViewWillEnter, onIonViewWillLeave } from '@ionic/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef } from 'vue';
import GalleryGrid from '../components/GalleryGrid.vue';
import GalleryJobBar from '../components/GalleryJobBar.vue';
import GalleryViewer from '../components/GalleryViewer.vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { skipLeftover, useBackCloses } from '../composables/backCloses';
import { toast } from '../composables/dialogs';
import { save, share } from '../composables/galleryActions';
import { useNav } from '../composables/nav';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import { allLabel, cameraPickGroups } from '../lib/cameraPick';
import { cachedProperties, explainError, getProperties, isAdmin, isConnectionFailure, loadPairing, refreshRole, type ServerProperty } from '../lib/forecastServer';
import { dayFor, dayTitle, GalleryList, GalleryNeedsUpdate, GalleryThumbs, getDays, NoAnimalFilter, sameFilter, StorageAway, type GalleryPhoto, type Place } from '../lib/gallery';
import { getAnimals, noneOf } from '../lib/galleryAnimals';
import { MAX, photosWord, shareNote } from '../lib/galleryOut';
import { HttpError } from '../lib/platform/http';
import { sweepCopies } from '../lib/platform/photoOut';
import { photosNeedApp, WEB_PHOTOS_NOTE } from '../lib/serverPhotos';
import { canSavePhotos, canSeeGallery, photoNotice } from '../lib/shareAccess';

const { push } = useNav();
const pairing = computed(() => forecastServer.pairing);
const allowed = computed(() => canSeeGallery(pairing.value));
/** Save and Share, and picking photos for them. */
const canSave = computed(() => canSavePhotos(pairing.value));
const elsewhere = computed(() => allowed.value && photosNeedApp());
const notice = computed(() => photoNotice(pairing.value));

const list = shallowRef<GalleryList | null>(null);
const thumbs = shallowRef<GalleryThumbs | null>(null);
const start = shallowRef<Kept['at']>(null);
const grid = ref<InstanceType<typeof GalleryGrid> | null>(null);
/** The camera filter: "all", "p:<property>" or "c:<camera>" (lib/cameraPick.ts). */
const pick = ref('all');
/** The animal filter: a key of `animals`; '': all photos. */
const animal = ref('');
/** Its choices with their photos; null: not asked yet, or a server too old for it (no picker). */
const animals = shallowRef<GalleryAnimal[] | null>(null);
/** The server has no animal filter: it can't fix an animal from here either. */
const oldServer = ref(false);
/** What didn't work, with what's on screen staying. */
const trouble = ref('');
const refused = ref(false);
const loading = ref(false);

/** A wide screen has the options in words on the title bar; a phone has icons, and Save and Share at the bottom. */
const width = typeof matchMedia === 'function' ? matchMedia('(min-width: 760px)') : null;
const wide = ref(!!width?.matches);
const measure = () => (wide.value = !!width?.matches);
onMounted(() => width?.addEventListener?.('change', measure));
onBeforeUnmount(() => width?.removeEventListener?.('change', measure));

// ---- cameras

const properties = ref<ServerProperty[]>([]);
const cameras = computed(() => {
  const seen = new Map<string, { camera: string; name: string; property_id: number }>();
  for (const p of properties.value) for (const c of p.cameras) if (!seen.has(c.camera)) seen.set(c.camera, { camera: c.camera, name: c.name, property_id: p.property_id });
  return [...seen.values()];
});
/** A camera's name; a new function when the names change, so what shows them follows. */
const cameraName = computed(() => {
  const names = new Map(cameras.value.map((c) => [c.camera, c.name]));
  return (id: string | null) => (id ? names.get(id) || id : 'No camera');
});
const groups = computed(() => cameraPickGroups(properties.value, cameras.value, pick.value.startsWith('p:') ? Number(pick.value.slice(2)) : undefined));
const picking = computed(() => groups.value.flatMap((g) => g.opts).find((o) => o.value === pick.value));
const camerasFor = (v: string): string[] =>
  v.startsWith('c:') ? [v.slice(2)] : v.startsWith('p:') ? cameras.value.filter((c) => c.property_id === Number(v.slice(2))).map((c) => c.camera) : [];

async function loadCameras() {
  const had = await cachedProperties().catch(() => null);
  if (had && !properties.value.length) properties.value = had;
  const got = await getProperties().catch(() => null);
  if (got) properties.value = got;
}

// ---- animals

/** The picked one keeps its name while it has no photos here. */
const animalWas = ref('');
const chosen = computed(() => (animal.value ? (animals.value?.find((a) => a.key === animal.value) ?? { key: animal.value, name: animalWas.value, photos: 0 }) : null));
const animalPicks = computed(() => {
  const all = animals.value ?? [];
  return chosen.value && !all.some((a) => a.key === animal.value) ? [...all, chosen.value] : all;
});
let askedAnimals = 0;
async function loadAnimals() {
  const mine = ++askedAnimals;
  const got = await getAnimals(camerasFor(pick.value)).catch(() => undefined); // no answer: the ones it had
  if (mine !== askedAnimals || got === undefined) return;
  oldServer.value = got === null;
  animals.value = got;
}

// ---- the photos

/** Loads asked for; only the last one counts. */
let asked = 0;
/** A newer list that waits while a photo is open: its place among the others stays till then. */
let waiting: GalleryList | null = null;
/** An animal was corrected: photos may have come and gone in days with the same count. */
let fixed = false;

function wrong(e: unknown) {
  refused.value = e instanceof HttpError && e.status === 401;
  // the owner may have just changed what this key opens: what it has now decides what's shown
  if (e instanceof HttpError && e.status === 403) void refreshRole().catch(() => {});
  trouble.value = refused.value
    ? 'Your server no longer accepts this key. Sign in or connect again.'
    : e instanceof GalleryNeedsUpdate || e instanceof StorageAway
      ? e.message
      : isConnectionFailure(e)
        ? 'No connection to your server. Check that it’s on and you have a signal.'
        : explainError(e);
}

const sameDays = (a: GalleryList, b: GalleryList) =>
  sameFilter(a, b) && a.days.length === b.days.length && a.days.every((d, i) => d.key === b.days[i].key && d.n === b.days[i].n);

/** The days again; what's on screen stays, and only what changed is drawn. */
async function load(): Promise<void> {
  if (!allowed.value || elsewhere.value) return;
  const mine = ++asked;
  loading.value = true;
  try {
    // a property that's gone, or whose cameras aren't known: all of them, and the page says so
    if (pick.value !== 'all' && !camerasFor(pick.value).length) pick.value = 'all';
    const cams = camerasFor(pick.value),
      which = animal.value,
      anew = fixed;
    void loadAnimals();
    const days = await getDays(cams, which);
    if (mine !== asked) return;
    trouble.value = '';
    refused.value = false;
    thumbs.value ??= new GalleryThumbs(wide.value ? 700 : 350);
    thumbs.value.onTrouble = wrong;
    const old = list.value;
    const next = new GalleryList(days, cams, old && !anew && old.animal === which && old.cameras.join() === cams.join() ? old : null, undefined, which);
    if (old && !anew && sameDays(old, next)) (waiting = null), grid.value?.resume();
    else if (opened.value) waiting = next;
    else (list.value = next), (fixed = false);
    thumbs.value.resume();
  } catch (e) {
    if (mine !== asked) return;
    if (e instanceof NoAnimalFilter) {
      // the server went back to an older version: every photo, and no picker
      animal.value = '';
      return load();
    }
    wrong(e);
  } finally {
    if (mine === asked) loading.value = false;
  }
}
const retry = () => void load();
async function refresh(ev: CustomEvent) {
  await load();
  void (ev.target as HTMLIonRefresherElement | null)?.complete?.();
}

/** Another camera or animal: its own photos, from the newest. The ones on screen stay until they're here. */
async function filter(v: string, a = animal.value) {
  if (v === pick.value && a === animal.value) return;
  const before = [pick.value, animal.value, animalWas.value];
  if (a !== animal.value) animalWas.value = animals.value?.find((x) => x.key === a)?.name ?? '';
  pick.value = v;
  animal.value = a;
  start.value = null;
  const had = list.value;
  await load();
  if (pick.value !== v || animal.value !== a) return;
  if (list.value !== had) {
    await nextTick();
    grid.value?.goTop();
  } else if (trouble.value) [pick.value, animal.value, animalWas.value] = before; // it didn't come: the choice says what's on screen
}

// ---- go to a date

const topDay = ref('');
const dated = computed(() => (void list.value?.rev.value, (list.value?.days ?? []).filter((d) => d.key && d.n)));
const dateBox = ref<HTMLInputElement | null>(null);
/** The device's own date picker, on the day that's at the top now. */
function openDate() {
  const d = dateBox.value;
  if (!d) return;
  d.value = topDay.value || dated.value[0]?.key || '';
  try {
    d.showPicker();
  } catch {
    d.focus();
    d.click();
  }
}
function goDate(v: string) {
  const to = v && dayFor(dated.value, v);
  if (!to) return;
  grid.value?.goDay(to);
  if (to !== v) void toast(`No photos on ${dayTitle(v)}. This is ${dayTitle(to)}.`, 3000);
}

// ---- pick several

const selecting = ref(false);
const picked = shallowReactive(new Map<number, GalleryPhoto>());
/** Where the last pick was: Shift goes on from there. */
let last: Place | null = null;
function selectOff() {
  selecting.value = false;
  picked.clear();
  last = null;
}
useBackCloses(selecting, selectOff, 170);
watch(canSave, (may) => may || selectOff());
const tooMany = (what: string) => void toast(`${what} ${MAX} is the most at once.`, 4000);

async function onPick(at: Place, range: boolean) {
  if (!canSave.value) return;
  selecting.value = true;
  const l = list.value;
  if (range && last && l) {
    const places = l.range(last, at, MAX);
    if (!places) return tooMany(`That’s more than ${MAX} photos, so none of them were added.`);
    last = at;
    return addAll(places, 'Those photos');
  }
  const p = l?.photo(at);
  if (!p) return;
  last = at;
  if (picked.delete(p.id)) return;
  if (picked.size >= MAX) return tooMany(`You have ${MAX} photos picked.`);
  picked.set(p.id, p);
}
/** All of these or, when that would be too many, none of them: said either way. */
async function addAll(places: Place[], what: string) {
  const l = list.value!;
  try {
    for (const key of new Set(places.map((p) => p.key))) await l.load(key, Math.max(...places.filter((p) => p.key === key).map((p) => p.i)));
  } catch (e) {
    return wrong(e);
  }
  if (!selecting.value) return;
  const ps = places.map((at) => l.photo(at)).filter((p) => p !== undefined);
  const all = new Set([...picked.keys(), ...ps.map((p) => p.id)]).size;
  if (all > MAX) return tooMany(`${what} would make it ${all} photos, so none of them were added.`);
  for (const p of ps) picked.set(p.id, p);
}
/** A day's check: all of it, or none when all of it was. */
async function onDay(key: string) {
  const d = list.value?.day(key);
  if (!d) return;
  if (d.photos.length >= d.n && d.photos.every((p) => picked.has(p.id))) return d.photos.forEach((p) => picked.delete(p.id));
  if (d.n > MAX) return tooMany(`${dayTitle(key)} has ${photosWord(d.n)}. Pick the ones you want one by one.`);
  await addAll(Array.from({ length: d.n }, (_, i) => ({ key, i })), dayTitle(key));
}
const doSave = () => void save([...picked.values()], selectOff);
const doShare = () => void share([...picked.values()], selectOff);
const title = computed(() => (!selecting.value ? 'Gallery' : picked.size ? `${picked.size} selected` : 'Pick photos'));

// ---- the open photo

const opened = shallowRef<Place | null>(null);
let openAt: Place | null = null;
let follow: ReturnType<typeof setTimeout> | undefined;
function openPhoto(at: Place) {
  openAt = at;
  opened.value = at;
}
/** The page behind goes along with the photo that's open: closing it shows its tile, and its neighbors' small pictures are ready. */
function onAt(at: Place) {
  openAt = at;
  clearTimeout(follow);
  follow = setTimeout(() => opened.value && grid.value?.reveal(at, true), 300);
}
async function closed() {
  clearTimeout(follow);
  opened.value = null;
  await nextTick();
  if (openAt) grid.value?.focus(openAt, true);
  if (waiting) list.value = waiting;
  waiting = null;
  if (fixed) await sift();
}
/** A photo's animal was corrected: the counts now, and the photos when it's closed (it stays open to see). */
function onFixed() {
  void loadAnimals();
  if (!animal.value) return;
  fixed = true;
  if (!opened.value) void sift();
}
/** The picked animal's photos again, the page staying where it is: one that isn't that animal any more goes. */
async function sift() {
  const key = openAt?.key ?? '',
    i = openAt?.i ?? 0;
  await load();
  await nextTick();
  const n = list.value?.day(key)?.n;
  if (n && !opened.value && document.activeElement === document.body) grid.value?.focus({ key, i: Math.min(i, n - 1) }, true);
}
onBeforeUnmount(() => clearTimeout(follow));
// the Gallery was taken off this key: its photos leave the memory at once
watch(allowed, (may) => {
  if (may) return;
  opened.value = null;
  thumbs.value?.clear();
  list.value = thumbs.value = waiting = null;
  forgetGallery();
});

// ---- coming and going

const count = computed(() => (void list.value?.rev.value, list.value?.total ?? 0));
const known = ref(forecastServer.loaded);
/** The server and key what's shown is from. */
let of = keyOf();
onIonViewWillEnter(async () => {
  if (!forecastServer.loaded) await loadPairing().catch(() => {});
  known.value = true;
  if (!allowed.value || elsewhere.value) {
    list.value = null;
    return forgetGallery();
  }
  if (of !== keyOf()) {
    list.value = thumbs.value = null;
    pick.value = 'all';
    animal.value = '';
    animals.value = null;
    of = keyOf();
  }
  if (!list.value && kept?.of === of) {
    pick.value = kept.pick;
    animals.value = kept.animals;
    animal.value = kept.animal;
    animalWas.value = kept.animals?.find((a) => a.key === kept!.animal)?.name ?? '';
    start.value = kept.at;
    thumbs.value = kept.thumbs;
    list.value = kept.list;
  }
  void sweepCopies();
  // a property's photos are asked for by its cameras: those first
  const cams = loadCameras();
  if (pick.value.startsWith('p:')) await cams;
  await load();
});
onIonViewDidEnter(() => {
  grid.value?.resume();
  if (!opened.value && !selecting.value) skipLeftover();
});
onIonViewWillLeave(() => {
  if (list.value && thumbs.value && of === keyOf()) kept = { of, list: waiting ?? list.value, thumbs: thumbs.value, pick: pick.value, animal: animal.value, animals: animals.value, at: grid.value?.where() ?? null };
  selectOff();
  // the open photo covers every page: another one opened over it (a share from another app) must be seen
  clearTimeout(follow);
  opened.value = null;
  if (waiting) list.value = waiting;
  waiting = null;
  grid.value?.pause();
});
useRetryWhenBack(() => !!trouble.value && !refused.value, load);

const openServer = () => void window.open(pairing.value!.url, '_blank', 'noopener');
</script>

<template>
  <AppPage :title="title" class="gallery-page" no-pad-bottom :on-back="selecting ? selectOff : undefined">
    <template v-if="list && allowed && !elsewhere" #actions>
      <div class="opts" :class="{ wide }">
        <template v-if="selecting">
          <template v-if="wide">
            <button type="button" class="opt" data-test="gallery-save-picked" :disabled="!picked.size" @click="doSave"><MdiIcon name="download" :size="20" />Save</button>
            <button type="button" class="opt" data-test="gallery-share-picked" :disabled="!picked.size" @click="doShare"><MdiIcon name="share-variant" :size="20" />Share</button>
          </template>
          <button type="button" class="opt" data-test="gallery-cancel" @click="selectOff">Cancel</button>
        </template>
        <template v-else>
          <label v-if="cameras.length > 1" class="opt" :class="{ on: pick !== 'all' }">
            <MdiIcon name="cctv" :size="22" />
            <span v-if="wide" class="words">{{ picking?.label ?? allLabel(groups) }}</span><small v-else>Cameras</small>
            <select aria-label="Cameras" data-test="gallery-cameras" :value="pick" @change="filter(($event.target as HTMLSelectElement).value)">
              <option value="all">{{ allLabel(groups) }}</option>
              <template v-for="g in groups" :key="g.label ?? ''">
                <optgroup v-if="g.label" :label="g.label">
                  <option v-for="o in g.opts" :key="o.value" :value="o.value">{{ o.label }}</option>
                </optgroup>
                <option v-for="o in g.label ? [] : g.opts" :key="o.value" :value="o.value">{{ o.label }}</option>
              </template>
            </select>
          </label>
          <label v-if="animalPicks.length > 1 || animal" class="opt" :class="{ on: animal }">
            <MdiIcon name="paw" :size="22" />
            <span v-if="wide" class="words">{{ chosen?.name ?? 'All photos' }}</span><small v-else>Animals</small>
            <select aria-label="Animals" data-test="gallery-animals" :value="animal" @change="filter(pick, ($event.target as HTMLSelectElement).value)">
              <option value="">All photos</option>
              <option v-for="a in animalPicks" :key="a.key" :value="a.key">{{ a.name }} ({{ a.photos.toLocaleString('en-US') }})</option>
            </select>
          </label>
          <span v-if="dated.length" class="dates">
            <button type="button" class="opt" aria-label="Go to a date" data-test="gallery-date" @click="openDate"><MdiIcon name="calendar-month-outline" :size="22" /><span v-if="wide">Go to date</span><small v-else>Date</small></button>
            <!-- the device's picker opens from this; the button is what's tapped -->
            <input ref="dateBox" type="date" tabindex="-1" aria-hidden="true" data-test="gallery-date-box" :min="dated[dated.length - 1].key" :max="dated[0].key" @change="goDate(($event.target as HTMLInputElement).value)" />
          </span>
          <button v-if="count && canSave" type="button" class="opt" data-test="gallery-select" @click="selecting = true"><MdiIcon v-if="wide" name="checkbox-multiple-marked-outline" :size="20" />Select</button>
        </template>
      </div>
    </template>

    <ion-refresher v-if="allowed && !elsewhere" slot="fixed" :disabled="selecting" @ion-refresh="refresh"><ion-refresher-content /></ion-refresher>

    <template v-if="!known" />
    <UiEmpty v-else-if="!pairing" icon="image-multiple-outline" title="No server connected" body="The Gallery shows the photos on your own CheapHunter Forecast server." data-test="gallery-none">
      <UiButton title="Connect a server" icon="qrcode-scan" data-test="connect-server" @click="push('/forecast/pair')" />
    </UiEmpty>
    <UiEmpty v-else-if="!allowed" icon="image-multiple-outline" title="The Gallery isn’t part of this key" body="It takes the admin access key, or a shared key its owner gave the Gallery." data-test="gallery-not-owner">
      <UiButton title="Back to the forecast" kind="secondary" @click="push('/forecast')" />
    </UiEmpty>
    <UiEmpty v-else-if="elsewhere" icon="image-multiple-outline" title="Photos aren’t shown here" :body="WEB_PHOTOS_NOTE" data-test="gallery-elsewhere">
      <UiButton title="Open your server’s page" icon="open-in-new" @click="openServer" />
    </UiEmpty>

    <template v-else-if="list">
      <!-- the notice a key that isn't the owner's must read goes here, above everything (lib/shareAccess.ts photoNotice) -->
      <p v-if="notice" class="notice" data-test="gallery-notice">{{ notice }}</p>
      <p v-if="count" class="status" data-test="gallery-count">
        <span>{{ photosWord(count) }}<template v-if="chosen"> · <b data-test="gallery-animal">{{ chosen.name }}</b></template><template v-if="picking"> · {{ picking.label }}</template></span>
        <button v-if="animal" type="button" class="link" data-test="gallery-every" @click="filter(pick, '')">Show all photos</button>
        <button v-if="pick !== 'all'" type="button" class="link" data-test="gallery-all" @click="filter('all')">Show all cameras</button>
      </p>
      <UiEmpty v-else-if="chosen" icon="paw" :title="noneOf(chosen)" :body="`Nothing from ${picking?.label ?? 'your cameras'} yet.`" data-test="gallery-no-animal">
        <UiButton title="Show all photos" data-test="gallery-every" @click="filter(pick, '')" />
      </UiEmpty>
      <UiEmpty v-else-if="pick !== 'all'" icon="cctv" title="No photos from here" :body="`Nothing from ${picking?.label ?? 'this camera'} yet.`" data-test="gallery-no-match">
        <UiButton title="Show all cameras" @click="filter('all')" />
      </UiEmpty>
      <UiEmpty v-else icon="image-multiple-outline" title="No photos yet" body="Photos show up here after the server has checked them for animals." data-test="gallery-empty">
        <UiButton v-if="isAdmin()" title="Upload photos" icon="upload" @click="push('/forecast/upload')" />
      </UiEmpty>
      <GalleryGrid
        v-show="count"
        ref="grid"
        :list="list"
        :thumbs="thumbs!"
        :picked="picked"
        :selecting="selecting"
        :look="!canSave"
        :camera="cameraName"
        :start="start"
        @open="openPhoto"
        @pick="onPick"
        @day="onDay"
        @trouble="wrong"
        @view="topDay = $event"
      />
    </template>
    <div v-else-if="!trouble" class="pad muted" role="status">Asking your server…</div>
    <UiEmpty v-else icon="image-multiple-outline" title="Can’t show your photos" :body="trouble" data-test="gallery-failed">
      <UiButton v-if="refused" title="Sign in again" icon="qrcode-scan" @click="push('/forecast/pair')" />
      <UiButton v-else title="Retry" icon="refresh" :loading="loading" data-test="gallery-retry" @click="retry" />
    </UiEmpty>

    <template v-if="(list && trouble) || (job.state !== 'idle' && !job.single) || selecting" #footer>
      <div v-if="list && trouble" class="foot bad" role="alert" data-test="gallery-trouble">
        <span>{{ trouble }}</span>
        <UiButton v-if="refused" title="Sign in again" kind="secondary" @click="push('/forecast/pair')" />
        <UiButton v-else title="Retry" kind="secondary" icon="refresh" :loading="loading" data-test="gallery-retry" @click="retry" />
      </div>
      <GalleryJobBar v-if="job.state !== 'idle' && !job.single" />
      <div v-if="selecting" class="foot" data-test="gallery-selectbar">
        <div v-if="!wide" class="two">
          <UiButton title="Save" icon="download" data-test="gallery-save-picked" :disabled="!picked.size" @click="doSave" />
          <UiButton title="Share" icon="share-variant" data-test="gallery-share-picked" :disabled="!picked.size" @click="doShare" />
        </div>
        <p class="note" data-test="gallery-note">{{ shareNote() }}</p>
      </div>
    </template>
    <template #overlay>
      <GalleryViewer v-if="opened && list" :list="list" :thumbs="thumbs!" :start="opened" :camera="cameraName" :animals="!oldServer" :fixed="onFixed" @at="onAt" @close="closed" />
    </template>
  </AppPage>
</template>

<style scoped>
.opts {
  display: flex;
  align-items: center;
  gap: 2px;
}
.opts.wide {
  gap: 8px;
}
.opt {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 48px;
  min-height: 48px;
  padding: 0 8px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}
/* on a phone an icon has its word under it, close together: the title needs its room too */
.opts:not(.wide) {
  gap: 0;
}
.opts:not(.wide) .opt {
  min-width: 44px;
  padding: 0 4px;
}
.opts:not(.wide) .opt:has(small) {
  flex-direction: column;
  gap: 1px;
  padding: 0 2px;
}
.opt small {
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.2;
}
@media (max-width: 359px) {
  .opt small {
    display: none;
  }
}
.wide .opt {
  padding: 0 12px;
  background: var(--ch-control);
  color: var(--ch-ink);
  min-height: 44px;
}
.opt:disabled {
  opacity: 0.45;
}
.opts .opt.on {
  background: var(--ch-soft);
  color: var(--ch-brand-ink);
}
.words {
  max-width: min(260px, 15vw);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* the device's own list, laid over its button */
.opt select {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
  font-size: 16px;
}
.opt:has(:focus-visible) {
  outline: 2px solid var(--ch-brand-ink);
}
.dates {
  position: relative;
}
.dates input {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 1px;
  padding: 0;
  border: 0;
  opacity: 0;
  pointer-events: none;
}
.status {
  margin: 0;
  min-height: 32px;
  padding: 8px 4px 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 12px;
  font-size: 14px;
  color: var(--ch-sub);
}
.notice {
  margin: 0;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.45;
  background: var(--ch-soft);
}
.link {
  min-height: 48px;
  padding: 0 8px;
  border: 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-weight: 600;
}
.foot {
  padding: 10px 16px;
}
.bad {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 14px;
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
}
.two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 8px;
}
.note {
  margin: 0;
  text-align: center;
  font-size: 12px;
  line-height: 1.35;
  color: var(--ch-sub);
}
</style>
<style>
/* the pictures use the whole width, on the server's wide pages too */
ion-app .gallery-page.shell-page .shell-col.shell-col {
  max-width: none;
}
ion-app .gallery-page.shell-page ion-toolbar.md,
ion-app .gallery-page.shell-page ion-toolbar.ios {
  --padding-start: 12px;
  --padding-end: 12px;
}
@media (min-width: 992px) {
  .gallery-page .shell-col {
    padding: 0 12px;
  }
}
</style>
