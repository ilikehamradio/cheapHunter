<script setup lang="ts">
// The Season log from the paired forecast server: pick a day, see that day's visits, one card per visit (the best
// photo for keys allowed photos, its time and camera, "AI guess N%", or "Confirmed" when checked by eye), with "All" or one
// animal. Worded like the day panel of the server's web page. Fetched when the screen opens or on pull-to-refresh,
// never in the background, and nothing is saved on the phone (photos live in memory and are revoked when not shown).
// The server decides which visits and photos a key gets; a key without photos sees the visits as text only.
import { IonRefresher, IonRefresherContent, onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import PhotoViewer, { type ViewerItem } from '../components/PhotoViewer.vue';
import SeasonShot from '../components/SeasonShot.vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import { useNav } from '../composables/nav';
import { ACTIVITY_NOTICE, explainError, forecastServer, isConnectionFailure, loadPairing, refreshRole, selectionFor } from '../lib/forecastServer';
import { HttpError } from '../lib/platform/http';
import {
  DAY_PAGE as PAGE, canSeePhotos, canSeeSeason, cardTime, dayCaption, dayCards, fmtDay, getSeason, PHOTOS_NOTICE, PhotoUrls, photosNeedApp, spottedOn, visitDays, type DayCard, type Season,
} from '../lib/serverPhotos';


const { push } = useNav();
const route = useRoute();
const pairing = computed(() => forecastServer.pairing);
const allowed = computed(() => canSeeSeason(pairing.value));
const guest = computed(() => pairing.value?.role !== 'admin');
/**
 * Photos are shown only to keys the server allows them, and only in the Android app. The web build (iPhone or any
 * browser) leaves them out on purpose and says so in the caption note; the server's own web page shows them.
 */
const photos = computed(() => canSeePhotos(pairing.value) && !photosNeedApp());

const season = ref<Season | null>(null);
const loading = ref(false);
const err = ref<string | null>(null);
const offline = ref(false);
const refused = ref<401 | 403 | null>(null);

const day = ref<string | null>(null);
const group = ref<'all' | string>('all');
const shownCount = ref(PAGE);
/** Bumped whenever the thumbnails start over (new URLs), so every card fetches its own again. */
const gen = ref(0);
const viewer = ref<{ items: ViewerItem[]; start: number } | null>(null);
/** Thumbnails' object URLs for the day on screen; all revoked when the day, animal or screen changes. */
let urls = new PhotoUrls(4);

const propertyId = computed(() => {
  const v = Number(route.query.property);
  return route.query.property !== undefined && Number.isInteger(v) ? v : undefined;
});
const cameraId = computed(() => (typeof route.query.camera === 'string' && route.query.camera ? route.query.camera : undefined));

const days = computed(() => (season.value ? visitDays(season.value) : []));
const spotted = computed(() => (season.value && day.value ? spottedOn(season.value, day.value) : []));
const total = computed(() => spotted.value.reduce((a, x) => a + x.visits, 0));
const cards = computed<DayCard[]>(() => (season.value && day.value ? dayCards(season.value, day.value, group.value) : []));
const visible = computed(() => cards.value.slice(0, shownCount.value));
const caption = computed(() =>
  day.value
    ? dayCaption({ day: day.value, all: group.value === 'all', name: spotted.value.find((x) => x.group === group.value)?.name ?? '', n: cards.value.length, photos: photos.value, needApp: canSeePhotos(pairing.value) && photosNeedApp() })
    : null,
);
const camNames = (c: DayCard) => c.cameras.map((id) => season.value?.cameras[id] ?? id).join(' + ');
const withPhotos = computed(() => (photos.value ? cards.value.filter((c) => c.photo != null) : []));

function fresh() {
  urls.clear();
  urls = new PhotoUrls(4);
  gen.value++;
  shownCount.value = PAGE;
}
function pickDay(d: string) {
  if (d === day.value) return;
  day.value = d;
  group.value = 'all';
  fresh();
}
function pickGroup(g: 'all' | string) {
  if (g === group.value) return;
  group.value = g;
  fresh();
}
function open(c: DayCard) {
  const items = withPhotos.value.map((x) => ({
    id: x.photo as number,
    caption: `${x.name} · ${fmtDay(x.start.slice(0, 10))} · ${cardTime(x)} · ${camNames(x)}`,
  }));
  const start = withPhotos.value.findIndex((x) => x.key === c.key);
  if (start >= 0) viewer.value = { items, start };
}

async function load() {
  if (!pairing.value || !allowed.value) return;
  loading.value = true;
  err.value = null;
  try {
    const s = await getSeason(selectionFor(propertyId.value, cameraId.value));
    season.value = s;
    offline.value = false;
    refused.value = null;
    const ds = visitDays(s).map((x) => x.day);
    if (!day.value || !ds.includes(day.value)) {
      day.value = ds[0] ?? null;
      group.value = 'all';
    }
    if (group.value !== 'all' && !spotted.value.some((x) => x.group === group.value)) group.value = 'all';
    fresh();
  } catch (e) {
    refused.value = e instanceof HttpError && (e.status === 401 || e.status === 403) ? e.status : null;
    offline.value = !refused.value && isConnectionFailure(e);
    if (refused.value) season.value = null;
    err.value =
      refused.value === 403
        ? "This key isn't allowed to see the season log here. The server's owner decides what a share key can read."
        : refused.value === 401
          ? 'The server no longer accepts this key. It may have been revoked: ask for a new one, or pair again.'
          : offline.value
            ? 'The season log and its photos need a connection to your server. Your saved forecast still shows on the Forecast screen.'
            : explainError(e);
  } finally {
    loading.value = false;
  }
}

useRetryWhenBack(
  () => offline.value,
  () => load(),
);

/** Forget what was shown: each visit starts afresh (another key may be paired by now), and nothing stays in memory. */
function forget() {
  viewer.value = null;
  urls.clear();
  season.value = null;
  day.value = null;
  group.value = 'all';
  err.value = null;
  offline.value = false;
  refused.value = null;
}

onIonViewWillEnter(async () => {
  forget();
  if (!forecastServer.loaded) await loadPairing();
  // the key's scopes may have changed on the server (photos turned on or off): ask again, quietly
  if (pairing.value) await refreshRole().catch(() => {});
  await load();
});
onIonViewDidLeave(forget);

watch(day, async () => {
  await nextTick();
  document.querySelector('.days .chip.active')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
});

async function refresh(ev: CustomEvent) {
  await load();
  (ev.target as any)?.complete?.();
}
</script>

<template>
  <AppPage title="Season log">
    <ion-refresher v-if="pairing && allowed" slot="fixed" @ion-refresh="refresh">
      <ion-refresher-content />
    </ion-refresher>

    <div class="banner notice" role="note"><MdiIcon name="scale-balance" :size="18" /> <span>{{ ACTIVITY_NOTICE }}</span></div>
    <div v-if="photos && guest" class="banner notice" role="note" data-test="photos-notice"><MdiIcon name="image-outline" :size="18" /> <span>{{ PHOTOS_NOTICE }}</span></div>

    <div v-if="!pairing" class="pad muted">No forecast server paired.</div>
    <div v-else-if="!allowed" class="pad muted">This key can read the forecast only. The season log is up to the server's owner.</div>
    <template v-else>
      <div v-if="err" class="banner" :class="offline ? 'off' : 'bad'" data-test="season-error">
        <span class="row"><MdiIcon v-if="offline" name="wifi-off" :size="18" /> {{ err }}</span>
        <div class="acts">
          <UiButton v-if="refused === 401" title="Pair again" kind="secondary" icon="qrcode-scan" @click="push('/forecast/pair')" />
          <UiButton v-if="offline" title="Try again" kind="secondary" icon="refresh" @click="load" />
          <UiButton v-if="offline" title="Saved forecast" kind="secondary" icon="paw" @click="push('/forecast')" />
        </div>
      </div>
      <div v-if="loading && !season" class="loading"><span class="spinner" /> Loading the season log…</div>

      <template v-if="season">
        <div v-if="!days.length" class="pad muted">No animal visits yet this season.</div>
        <template v-else-if="day">
          <div class="days" role="group" aria-label="Day">
            <UiChip v-for="d in days" :key="d.day" :label="`${fmtDay(d.day)} · ${d.visits}`" :active="d.day === day" @click="pickDay(d.day)" />
          </div>

          <div class="daychips" role="group" aria-label="Animals spotted that day" data-test="pills">
            <span class="lbl">Animals spotted:</span>
            <UiChip :label="`All ${total}`" :active="group === 'all'" data-test="pill-all" @click="pickGroup('all')" />
            <UiChip v-for="s in spotted" :key="s.group" :label="`${s.name} ${s.visits}`" :active="group === s.group" @click="pickGroup(s.group)" />
          </div>

          <div v-if="caption" class="daycap">
            <h4 data-test="caption">{{ caption.head }}</h4>
            <p v-if="caption.note" class="note" data-test="caption-note">{{ caption.note }}</p>
            <p v-else-if="photos && !withPhotos.length && cards.length" class="note">
              {{ guest ? 'No photos from this day are shared with this key.' : 'No photos of these visits on the server.' }}
            </p>
          </div>

          <div class="gallery" :key="gen">
            <SeasonShot
              v-for="c in visible"
              :key="c.key"
              :card="photos ? c : { ...c, photo: null }"
              :urls="urls"
              :named="group === 'all'"
              :cameras="camNames(c)"
              :guest="guest"
              @open="open(c)"
            />
          </div>
          <div v-if="cards.length > visible.length" class="more">
            <UiButton :title="`Show ${Math.min(PAGE, cards.length - visible.length)} more (${cards.length - visible.length} left)`" kind="secondary" data-test="more" @click="shownCount += PAGE" />
          </div>
        </template>
        <p class="muted foot">
          From your CheapHunter Forecast server, loaded when you open this screen. Nothing here is saved on the phone<template v-if="photos">: photos are shown, never stored</template>.
          <template v-if="photos && guest"> Photos where the server spotted a person or a vehicle are never shared.</template>
        </p>
      </template>
    </template>

    <PhotoViewer v-if="viewer" :items="viewer.items" :start="viewer.start" :guest="guest" @close="viewer = null" />
  </AppPage>
</template>

<style scoped>
.banner {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ch-soft);
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.notice {
  flex-direction: row;
  align-items: flex-start;
  gap: 8px;
  background: #fff4d6;
  color: #5b4500;
}
.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger);
}
.off {
  color: var(--ch-ink);
}
.row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px;
  color: var(--ch-sub);
}
.spinner {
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
.days {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 14px 16px 4px;
  scrollbar-width: none;
}
.days :deep(.chip) {
  flex: none;
  white-space: nowrap;
}
.daychips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 12px 16px 0;
}
.lbl {
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
  margin-right: 2px;
}
.daycap {
  margin: 16px 16px 0;
}
.daycap h4 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  color: var(--ch-ink);
}
.note {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.gallery {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
  margin: 10px 16px 0;
}
.more {
  display: flex;
  justify-content: center;
  margin: 14px 16px 0;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
