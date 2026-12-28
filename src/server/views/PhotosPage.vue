<script setup lang="ts">
/**
 * Photos, in the new pages: bucks first, then the less common visitors, rarest first, each as a grid of the app's own
 * photo cards (SeasonShot), with the app's own viewer (all of a visit's photos) and "Wrong animal?" picker (FixAnimalSheet) for the owner. A fix
 * shows on its card at once with a small spinner; nothing reloads. Photos are shown, never stored in the browser.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import FixAnimalSheet from '../../components/FixAnimalSheet.vue';
import PhotoViewer, { type ViewerItem } from '../../components/PhotoViewer.vue';
import SameOfferPanel from '../../components/SameOffer.vue';
import SeasonShot from '../../components/SeasonShot.vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiEmpty from '../../components/ui/UiEmpty.vue';
import { presentToast, toast } from '../../composables/dialogs';
import { fixOnePhoto, useSeasonFixes } from '../../composables/seasonFixes';
import { canFixAnimals, pickedGroup, whyNotSaved, type Correction, type FixPick } from '../../lib/fixAnimal';
import { clearSame, undoClear, waitForSame, type SameOffer, type SamePhoto } from '../../lib/sameThing';
import { explainError, forecastServer } from '../../lib/forecastServer';
import { badge, canSeePhotos, cardTime, fmtClock, fmtDay, getSeason, PhotoUrls, type DayCard, type Season } from '../../lib/serverPhotos';
import { canSeePeople, photoNotice } from '../../lib/shareAccess';
import { getVisitPhotos, hasAllDeer, type CardVisit } from '../../lib/visitPhotos';
import { galleries, skippedLine } from '../gallery';

const STEP = 12;

const router = useIonRouter();
const season = ref<Season | null>(null);
const loading = ref(false);
const error = ref('');
const shown = reactive<Record<string, number>>({});
const fixing = ref<string | null>(null);
const viewer = ref<{ items: ViewerItem[]; start: number } | null>(null);
/** After a fix to "Not an animal": older photos that may show the same thing, under that card (or in the viewer). */
const offer = ref<{ same: SameOffer; key: string; after: string | null; inside: boolean; photo?: number } | null>(null);
let urls = new PhotoUrls(4, 600);
let open = false;

const admin = computed(() => forecastServer.pairing?.role === 'admin');
const guest = computed(() => !admin.value);
const allowed = computed(() => canSeePhotos(forecastServer.pairing));
const fixable = computed(() => canFixAnimals(forecastServer.pairing));
const list = computed(() => galleries(season.value));

async function load() {
  if (!allowed.value) return;
  loading.value = true;
  try {
    const s = await getSeason();
    if (!open) return;
    season.value = s;
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
  } finally {
    loading.value = false;
  }
}
onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  viewer.value = null;
  fixing.value = null;
  offer.value = null;
  fixes.reset();
  urls.clear();
  urls = new PhotoUrls(4, 600);
});

const quiet = async () => (open && allowed.value ? getSeason() : null);
const cards = computed(() => list.value.flatMap((g) => visible(g)));
const fixes = useSeasonFixes(season, quiet, (key) => cards.value.some((c) => c.key === key) || !!viewer.value?.items.some((x) => x.key === key));
const camNames = (c: DayCard) => c.cameras.map((id) => season.value?.cameras[id] ?? id).join(' + ');
const fixFrom = (c: DayCard) => (c.group === 'deer_all' ? null : c.group);
const fixWas = (c: DayCard) => `${badge(c)} · ${cardTime(c)}`;
function visible(g: { group: string; cards: DayCard[] }) {
  return g.cards.slice(0, shown[g.group] ?? STEP);
}
function toggleFix(c: DayCard) {
  fixes.failed.delete(c.key);
  offer.value = null;
  fixing.value = fixing.value === c.key ? null : c.key;
}

/** The log again, quietly: now, and once more when the server has had a moment to count the photos again. */
function catchUp() {
  for (const ms of [0, 4000])
    setTimeout(async () => {
      const was = season.value;
      if (!was || fixes.saving.size) return;
      const fresh = await quiet().catch(() => null);
      if (fresh && season.value === was && !fixes.saving.size) season.value = fresh;
    }, ms);
}
/** The picked photos are cleared: the panel goes at once, the server finishes behind it, and a message has Undo. */
async function clearPicked(xs: SamePhoto[]) {
  offer.value = null;
  const r = await clearSame(xs);
  if (r.error) void toast(`Couldn’t clear ${r.photos ? 'all of them' : 'the photos'}: ${whyNotSaved(r.error)}`, 5000);
  if (!r.photos) return;
  catchUp();
  const n = `${r.photos} ${r.photos === 1 ? 'photo' : 'photos'}`;
  const t = await presentToast({
    message: `${n} cleared. ${r.photos === 1 ? 'It doesn’t' : 'They don’t'} count as an animal any more.`,
    duration: 8000,
    ...(r.batches.length ? { buttons: [{ text: 'Undo', role: 'undo' }] } : {}),
  });
  if ((await t.onDidDismiss()).role !== 'undo') return;
  try {
    await undoClear(r.batches);
    void toast(`${n} count again.`);
  } catch (e) {
    void toast(`Couldn’t undo: ${whyNotSaved(e)}`, 5000);
  }
  catchUp();
}
/** "Whole photo" in the offer: the viewer, only to look (the offer stays as it is behind it). */
function openSame(i: number) {
  const items = (offer.value?.same.photos ?? []).map((x) => ({ id: x.photo_id, key: `same|${x.det_id}`, caption: `${fmtDay(x.ts.slice(0, 10))} · ${fmtClock(x.ts)}` }));
  viewer.value = { items, start: i };
}
function closeViewer() {
  viewer.value = null;
  if (offer.value) offer.value.inside = false;
}
/** After a saved "Not an animal": more photos of the same thing, once the server has found them (sameThing.ts). */
async function offerSame(r: Correction, key: string, inside: () => boolean, photo?: number) {
  const same = await waitForSame(r, () => open);
  if (same && !fixing.value) offer.value = { same, key, after: key, inside: inside(), photo };
}
/** A card's visit, for the viewer (its photos come when it's opened). */
const visitOf = (c: DayCard): CardVisit => ({ card: c, photos: null, partial: false, allDeer: !!season.value && hasAllDeer(season.value, c) });
/** Picked in the picker under card c: shown on it at once, saved in the background. */
function picked(c: DayCard, p: FixPick) {
  fixing.value = null;
  if ('photo_id' in p.target && (c.photos ?? 1) > 1) {
    // "Only this photo" of a longer visit: the rest of it stays what it was, which takes the visit's own photos
    const visit = reactive(visitOf(c)) as CardVisit;
    fixOnePhoto(fixes, c.key, visit, p.target.photo_id, p, { saved: (r) => void offerSame(r, c.key, () => false) });
    void getVisitPhotos(c).then((ps) => {
      if (!fixes.saving.has(c.key)) return; // saved by now: the server's own log is on its way
      visit.photos = ps;
      fixes.redraw();
    }, () => {});
    return;
  }
  fixes.fix(c.key, { group: pickedGroup(p, c.group), start: c.start, cameras: c.cameras }, p, {
    saved: (r) => void offerSame(r, c.key, () => false),
  });
}
/** Picked in the photo viewer: the same, on that photo's own card, and the viewer's caption follows. */
function pickedInViewer(item: ViewerItem, p: FixPick, photo?: number) {
  const f = item.fix;
  if (!f) return;
  const here = () => !!viewer.value?.items.some((x) => x.key === item.key);
  if (photo !== undefined && item.visit) {
    offer.value = null;
    fixOnePhoto(fixes, item.key, item.visit, photo, p, { saved: (r) => void offerSame(r, item.key, here, photo) });
    return;
  }
  const all = list.value.flatMap((g) => g.cards);
  const same = (x: DayCard) => x.photo === item.id && x.group === f.at.group;
  const c = all.find((x) => x.key === item.key && same(x)) ?? all.find(same);
  if (c) (item.key = c.key), (f.at = { group: c.group, start: c.start, cameras: c.cameras });
  const was = { caption: item.caption, fix: { ...f } };
  const animal = p.group !== 'none' && p.group !== 'people';
  offer.value = null;
  fixes.fix(item.key, was.fix.at, p, {
    show: () => {
      item.caption = was.caption.replace(/^[^·]*·/, `${p.name} ·`);
      item.fix = { ...was.fix, from: p.label, was: `Checked by you: ${p.name}` };
      if (animal) (item.fix.target = { photo_id: item.id, from: p.label }), (item.fix.at = { ...was.fix.at, group: p.label });
    },
    back: () => {
      item.caption = was.caption;
      item.fix = { ...was.fix };
    },
    saved: (r) => {
      if (p.looked && item.fix) item.fix.target = { correction_id: r.correction_id };
      void offerSame(r, item.key, here);
    },
  });
}
function show(g: { cards: DayCard[] }, c: DayCard) {
  const items = g.cards.map((x) => ({
    id: x.photo as number,
    key: x.key,
    ts: x.start,
    caption: `${x.name} · ${fmtDay(x.start.slice(0, 10))} · ${cardTime(x)} · ${camNames(x)}`,
    fix: fixable.value ? { target: { photo_id: x.photo as number, from: x.group }, from: fixFrom(x), was: fixWas(x), at: { group: x.group, start: x.start, cameras: x.cameras } } : undefined,
    // a server that says how many photos each visit has: all of them can be looked at
    ...(x.photos !== undefined ? { visit: visitOf(x) } : {}),
  }));
  const start = g.cards.findIndex((x) => x.key === c.key);
  if (start >= 0) viewer.value = { items, start };
}
/** "Show this day" in the viewer: the Season log on the photo's day. */
function showDay(day: string) {
  closeViewer();
  router.push(`/forecast/season?day=${day}`);
}
const teach = () => router.push('/teach');
</script>

<template>
  <AppPage title="Photos">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <UiEmpty v-if="!allowed" icon="image-off-outline" title="No photos with this key" body="The owner didn’t share photos with this key. The forecast and the Season log still work." data-test="photos-notallowed" />
    <template v-else>
      <div class="top">
        <p class="lead">Bucks first, then the less common visitors, rarest first. Every visit of every animal is in the Season log.</p>
        <UiButton v-if="admin" title="Upload" icon="upload" kind="secondary" data-test="photos-upload" @click="router.push('/forecast/upload')" />
      </div>
      <p v-if="photoNotice(forecastServer.pairing)" class="law" role="note" data-test="photos-notice">{{ photoNotice(forecastServer.pairing) }}</p>
      <p v-if="error" class="err" role="alert" data-test="photos-error">{{ error }}</p>
      <template v-if="season">
        <section v-for="g in list" :key="g.group" class="gal" :data-test="`gallery-${g.group}`">
          <div class="head">
            <h2>{{ g.title }}</h2>
            <span class="count">{{ g.cards.length }}</span>
          </div>
          <div class="grid">
            <template v-for="c in visible(g)" :key="c.key">
              <SeasonShot :card="c" :urls="urls" :named="false" :cameras="`${fmtDay(c.start.slice(0, 10))} · ${camNames(c)}`" :guest="guest" :fixable="fixable" :fixing="fixing === c.key" :saving="fixes.saving.has(c.key)" :failed="fixes.failed.get(c.key)?.text" @retry="fixes.failed.get(c.key)?.retry()" @open="show(g, c)" @fix="toggleFix(c)" />
              <FixAnimalSheet
                v-if="fixing === c.key"
                class="sheet"
                :target="{ card: { group: c.group, start: c.start, end: c.end, cameras: c.cameras } }"
                :from="fixFrom(c)"
                :was="fixWas(c)"
                :most="c.most"
                :kinds="c.kinds"
                :photo="c.photo"
                what="This visit"
                @close="fixing = null"
                @pick="(p) => picked(c, p)"
              />
              <SameOfferPanel v-if="offer && !offer.inside && offer.after === c.key" class="sheet" :offer="offer.same" can-open @close="offer = null" @open="openSame" @clear="clearPicked" />
            </template>
          </div>
          <div v-if="g.cards.length > visible(g).length" class="more">
            <UiButton :title="`Show ${Math.min(STEP * 2, g.cards.length - visible(g).length)} more (${g.cards.length - visible(g).length} left)`" kind="secondary" :data-test="`more-${g.group}`" @click="shown[g.group] = (shown[g.group] ?? STEP) + STEP * 2" />
          </div>
          <p v-if="g.skipped" class="note" :data-test="`skipped-${g.group}`">
            {{ skippedLine(g) }}
            <button v-if="admin" class="link" type="button" @click="teach">Check them in Teach</button>
          </p>
        </section>
        <UiEmpty
          v-if="!list.length"
          icon="image-outline"
          :title="season.first ? 'No bucks or less common visitors yet' : 'No photos yet'"
          :body="season.first ? 'Every visit so far is in the Season log.' : admin ? 'Upload some, or connect where your photos are in Settings.' : 'Nothing has been shared with this key yet.'"
          data-test="photos-empty"
        />
      </template>
      <p class="foot">Photos are shown, never stored in this browser.<template v-if="guest && !canSeePeople(forecastServer.pairing)"> Photos where the server spotted a person or a vehicle are never shared.</template></p>
    </template>
    <PhotoViewer v-if="viewer" :items="viewer.items" :start="viewer.start" :guest="guest" :saving="fixes.saving" :failed="fixes.failed" :offer="offer?.inside ? offer : null" :names="season?.names" :cameras="season?.cameras" :thumbs="urls" @clear="clearPicked" @offer-close="offer = null" day-link @day="showDay" @close="closeViewer" @fix="pickedInViewer" />
  </AppPage>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 14px 16px 0;
}
.lead {
  flex: 1;
  margin: 0 4px;
  color: var(--ch-sub);
  font-size: 14px;
}
.top .ui-btn {
  flex: none;
}
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.gal {
  margin: 18px 16px 0;
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0 4px 8px;
}
h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
  letter-spacing: 0.6px;
}
.count {
  font-size: 15px;
  font-weight: 700;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
}
.sheet {
  grid-column: 1 / -1;
}
.more {
  margin-top: 12px;
}
.law {
  margin: 12px 4px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 13px;
  line-height: 1.38;
}
.note,
.foot {
  margin: 10px 4px 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.foot {
  margin: 18px 20px 0;
}
.link {
  margin-left: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
}
.spin {
  width: 18px;
  height: 18px;
  margin: 0 14px;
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
