<script setup lang="ts">
// The Season log from the paired forecast server, "photos by day" like the server's web page: one month at a time
// (month and year pickers, ‹ ›, "Back to this month"; it opens on this month), a Cameras picker ("All cameras" first;
// the same choice as the Forecast screen's pickers), a calendar of the month, and the day picked: that day's visits,
// one card per visit (the best photo for keys allowed photos, its time and camera, and a badge in the web page's words:
// "Very likely buck", "Probably buck", "Maybe buck", or "Checked by you"). "Animals spotted" (All, or one animal) sits over the
// calendar and over a range's list: one pick, and everything below it follows. Fetched when the screen opens, on pull-to-refresh or when the
// cameras change, never in the background, and nothing is saved on the phone (photos live in memory and are revoked
// when not shown). The server decides which cameras, visits and photos a key gets; a key without photos sees the
// visits as text only. It always opens on "Last 14 days" (it took over the old Recent activity screen; ?view=recent is
// it too): the animals spotted in the range, counted in visits as the calendar counts, then those visits newest first as
// the same cards, grouped by day, each day with a way to it on the calendar. Every other range (Last 7 days, Last 30
// days, the whole season, Custom from and to) and the calendar are one tap away; the range picked goes in the address
// (?range=…), so a link opens it, but nothing is remembered: the next visit opens on Last 14 days again. A long range
// shows a page of cards at a time and adds the next as the list nears its end. "Wrong animal?" is only under a card
// with a photo to judge.
import { IonRefresher, IonRefresherContent, onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import PhotoViewer, { type ViewerItem } from '../components/PhotoViewer.vue';
import AnimalChips from '../components/AnimalChips.vue';
import SeasonCalendar from '../components/SeasonCalendar.vue';
import SeasonDayFacts from '../components/SeasonDayFacts.vue';
import SeasonShot from '../components/SeasonShot.vue';
import FixAnimalSheet from '../components/FixAnimalSheet.vue';
import { canFixAnimals, pickedGroup, whyNotSaved, type Correction, type FixPick } from '../lib/fixAnimal';
import SameOfferPanel from '../components/SameOffer.vue';
import { presentToast, toast } from '../composables/dialogs';
import { fixOnePhoto, useSeasonFixes, type FixHooks } from '../composables/seasonFixes';
import { getVisitPhotos, hasAllDeer, type CardVisit } from '../lib/visitPhotos';
import { clearSame, undoClear, waitForSame, type SameOffer, type SamePhoto } from '../lib/sameThing';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiCols from '../components/ui/UiCols.vue';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import { useNav } from '../composables/nav';
import { ACTIVITY_NOTICE, clearPick, explainError, forecastPick, forecastServer, isConnectionFailure, loadPairing, pickedSelection, refreshRole, thisDevice } from '../lib/forecastServer';
import { HttpError } from '../lib/platform/http';
import {
  animalWord, badge, DAY_PAGE as PAGE, calRange, canSeePhotos, canSeeSeason, cardTime, dayCaption, dayCards, dayCounts, fmtClock, fmtDay, getSeason, MONTHS, monthName, monthOf, monthWeeks, PhotoUrls,
  dayTotals, daysBetween, fmtSpan, parseSeasonView, photosNeedApp, RANGES, rangeSpan, rangeWords, recentCards, recentTotals, seasonViewQuery, serverToday, spottedIn,
  startDay, WEB_PHOTOS_NOTE, withPicked, type DayCard, type Season, type SeasonRange,
} from '../lib/serverPhotos';
import { canSeePeople, photoNotice } from '../lib/shareAccess';
import { allLabel, cameraPickGroups, cameraPickValue, mixLabel, parseCameraPick } from '../lib/cameraPick';
import CameraMix from '../components/CameraMix.vue';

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
const what = computed<'photos' | 'visits'>(() => (photos.value ? 'photos' : 'visits'));

/**
 * The season log as the server sent it. Shallow: a whole season can hold thousands of visits, and nothing changes
 * inside it (a fix makes a new one), so Vue needn't watch each visit.
 */
const season = shallowRef<Season | null>(null);
const loading = ref(false);
const err = ref<string | null>(null);
const offline = ref(false);
const refused = ref<401 | 403 | null>(null);

/** The month shown (year * 12 + month); null until the first load, which shows this month. Lasts while the screen is open. */
const calMonth = ref<number | null>(null);
const day = ref<string | null>(null);
/** The day was tapped (not picked to start), and why a day was picked to start: "today" or "latest". */
const dayPicked = ref(false);
const auto = ref<'today' | 'latest' | ''>('');
const today = ref(serverToday(null));
/**
 * The animal picked under "Animals spotted", one pick for the whole screen: the calendar's numbers, colors and
 * sentence, the day below and the ranges. It stays through other days, months, ranges and cameras (0 if it isn't there).
 */
const group = ref<'all' | string>('all');
/** Its name, kept for cameras whose season log doesn't have it. */
const groupName = ref('');
const shownCount = ref(PAGE);
/** Bumped whenever the thumbnails start over (new URLs), so every card fetches its own again. */
const gen = ref(0);
const viewer = ref<{ items: ViewerItem[]; start: number } | null>(null);
/** A range of days as one list (it opens on Last 14 days), or the calendar (one month, one day at a time). */
const view = ref<'calendar' | 'range'>('range');
const rangeId = ref<SeasonRange>('14');
/** Custom's from and to, as picked (rangeSpan keeps them inside the season and in order). */
const custom = ref<{ from?: string; to?: string }>({});
/**
 * "Wrong animal?" (FixAnimalSheet): the card its picker is open under. Picking closes it; the card shows the new
 * animal at once, with a small spinner until the server has it (useSeasonFixes): no reload, no redraw.
 */
const fixing = ref<{ key: string; card: DayCard } | null>(null);
/**
 * After "Not an animal": more photos of the same thing, offered where its card was (after: the card before it) or, inside,
 * under the photo in the viewer (key: that photo's card).
 */
const offer = ref<{ same: SameOffer; key: string; after: string | null; inside: boolean; photo?: number } | null>(null);
/** Counts up when the owner goes to another day, range or camera, or leaves: an offer still on its way isn't shown. */
let moved = 0;
function closeSheets() {
  moved++;
  fixing.value = null;
  offer.value = null;
}
const fixable = computed(() => canFixAnimals(pairing.value));
/**
 * Thumbnails' object URLs: each photo's fetched once and kept while the screen is open (switching days, animals or
 * views, and loading again after a fix, show it at once, with no flicker), all revoked when the screen is left or
 * the cameras change.
 */
const THUMBS_KEPT = 600;
let urls = new PhotoUrls(4, THUMBS_KEPT);
/** The server, key and cameras the cards on screen came from: loading the same again (a fix, pull to refresh) keeps them. */
let shownFor: string | null = null;
/** The ?camera= / ?property= this screen was opened with, once applied (a linked spot's "Season log"). */
let applied: string | null = null;

/** Every animal's visits by day: which days and months have any. */
const anyCounts = computed(() => (season.value ? dayCounts(season.value) : { visits: {}, photos: {} }));
/** The picked animal's: the calendar's numbers. */
const counts = computed(() => (season.value && group.value !== 'all' ? dayCounts(season.value, group.value) : anyCounts.value));
/** The picked animal inside a sentence: "doe" ("animal" for all of them). */
const word = computed(() => (group.value === 'all' ? 'animal' : animalWord(groupName.value)));
const range = computed(() => (season.value?.first ? calRange(season.value.first, season.value.last, today.value) : null));
const thisMonth = computed(() => monthOf(today.value));
/** Months with any photo: a camera hour, or a visit. */
const withData = computed(() => {
  const out = new Set<number>();
  if (!season.value) return out;
  for (const [d, h] of Object.entries(season.value.covered)) if (h > 0) out.add(monthOf(d));
  for (const d of Object.keys(anyCounts.value.visits)) out.add(monthOf(d));
  return out;
});
const most = computed(() => Math.max(1, ...Object.values(counts.value.visits)));
const year = computed(() => (calMonth.value === null ? 0 : Math.floor(calMonth.value / 12)));
const years = computed(() => {
  const r = range.value;
  if (!r) return [];
  const out: number[] = [];
  for (let y = Math.floor(r.min / 12); y <= Math.floor(r.max / 12); y++) out.push(y);
  return out;
});
const yearHas = (y: number) => [...withData.value].some((k) => Math.floor(k / 12) === y);
const monthOptions = computed(() =>
  MONTHS.map((nm, i) => {
    const k = year.value * 12 + i,
      out = !range.value || k < range.value.min || k > range.value.max;
    return { k, label: nm + (out || withData.value.has(k) ? '' : ' (none)'), disabled: out };
  }),
);
/** The days of the month shown, and the animals spotted in it: the chips over the calendar. */
const monthDays = computed(() => (calMonth.value === null ? [] : monthWeeks(calMonth.value).flat().filter((d): d is string => !!d)));
const monthSpotted = computed(() => (season.value ? withPicked(spottedIn(season.value, monthDays.value), group.value, groupName.value) : []));
const monthAll = computed(() => monthDays.value.reduce((n, d) => n + (anyCounts.value.visits[d] ?? 0), 0));
/** The month's line: the picked animal's visits, and on how many of the days a camera was on they came. */
const monthLine = computed(() => {
  if (calMonth.value === null || !season.value) return '';
  let visits = 0,
    seen = 0,
    on = 0;
  for (const d of monthDays.value) {
    const n = counts.value.visits[d] ?? 0;
    visits += n;
    if (n) seen++;
    if (season.value.covered[d] > 0 || anyCounts.value.visits[d]) on++; // a visit means a camera was on
  }
  if (!on) return '';
  const days = `${on === 1 ? 'the one day' : `the ${on} days`} a camera was on in ${monthName(calMonth.value)}`;
  if (!visits) return `No ${word.value} visits on ${on === 1 ? '' : 'any of '}${days}`;
  return `${visits} ${word.value} visit${visits === 1 ? '' : 's'} on ${on === 1 ? '' : `${seen} of `}${days}`;
});
/** The color key: the picked animal's visits each color stands for, over the whole season. */
const legend = computed(() => {
  const mx = most.value,
    lo = (q: number) => Math.floor((mx * (q - 1)) / 5) + 1,
    out: { q: number; label: string }[] = [];
  for (let q = 1; q <= 5; q++) {
    const a = lo(q),
      b = q < 5 ? lo(q + 1) - 1 : mx;
    if (b >= a) out.push({ q, label: a === b ? `${a}` : `${a}–${b}` });
  }
  return out;
});
/** The nearest months with photos, before and after the one shown (an empty month is never a dead end). */
const nearMonths = computed(() => {
  const m = calMonth.value,
    r = range.value;
  if (m === null || !r) return { prev: null, next: null };
  const ks = [...withData.value].filter((k) => k >= r.min && k <= r.max).sort((a, b) => a - b);
  return { prev: ks.filter((k) => k < m).pop() ?? null, next: ks.find((k) => k > m) ?? null };
});

// ---- the Cameras picker: the same choice as the Forecast screen's Cameras picker (forecastPick, cameraPick.ts)
const cams = computed(() =>
  season.value ? Object.entries(season.value.cameras).map(([camera, name]) => ({ camera, name, property_id: season.value!.cameraProperty[camera] })) : [],
);
const camGroups = computed(() => (season.value ? cameraPickGroups(season.value.properties, cams.value, forecastPick.propertyId) : []));
const camAll = computed(() => allLabel(camGroups.value));
const camValue = computed(() => cameraPickValue(forecastPick.propertyId, forecastPick.cameraId, forecastPick.mix));
const camTitle = computed(() => (forecastPick.mix ? mixLabel(cams.value, forecastPick.mix) : null) ?? camGroups.value.flatMap((g) => g.opts).find((o) => o.value === camValue.value)?.title ?? camAll.value);
const camPicked = computed(() => camValue.value !== 'all');

/** The checklist of cameras ("Pick cameras…") is open under the picker. */
const mixing = ref(false);
function pickCameras(v: string) {
  if (v === 'mix') return void (mixing.value = true);
  mixing.value = false;
  if (v === camValue.value) return;
  Object.assign(forecastPick, parseCameraPick(v, (c) => season.value?.cameraProperty[c]));
  fixes.reset();
  void load();
}
function pickMix(p: Partial<typeof forecastPick>) {
  mixing.value = false;
  Object.assign(forecastPick, p);
  fixes.reset();
  void load();
}

/** Days someone was at a camera: a card pull, a refill, a check, or a person on a photo (the owner's own log only). */
const peopleDays = computed<Record<string, boolean>>(() => Object.fromEntries((season.value?.people ?? []).map((t) => [t.slice(0, 10), true])));
const peopleShown = computed(() => calMonth.value !== null && Object.keys(peopleDays.value).some((d) => monthOf(d) === calMonth.value));

// ---- the day panel
/** All, as the calendar counts: a buck and a doe that came together are one visit (one card, "Buck + Doe"). */
const totals = computed(() => (season.value && day.value ? dayTotals(season.value, day.value) : { all: 0, deer: null, others: 0 }));
const cards = computed<DayCard[]>(() => (season.value && day.value ? dayCards(season.value, day.value, group.value) : []));
const visible = computed(() => cards.value.slice(0, shownCount.value));
const caption = computed(() =>
  day.value
    ? dayCaption({
        day: day.value,
        all: group.value === 'all',
        name: groupName.value,
        n: cards.value.length,
        photos: photos.value,
        needApp: canSeePhotos(pairing.value) && photosNeedApp(),
        auto: dayPicked.value ? '' : auto.value,
        month: calMonth.value === null ? '' : MONTHS[calMonth.value % 12],
        today: day.value === today.value,
        deer: totals.value.deer,
        others: group.value === 'all' ? totals.value.others : totals.value.all,
      })
    : null,
);
const camNames = (c: DayCard) => c.cameras.map((id) => season.value?.cameras[id] ?? id).join(' + ');

// ---- the range view (Last 14 days to start)
const span = computed(() => rangeSpan(rangeId.value, today.value, season.value?.first ?? null, season.value?.last ?? null, custom.value, season.value?.seasonStart));
const seasonSpan = computed(() => rangeSpan('season', today.value, season.value?.first ?? null, season.value?.last ?? null, undefined, season.value?.seasonStart));
/** The log's first day: Custom goes back past the season start, to the oldest photo. */
const logStart = computed(() => rangeSpan('season', today.value, season.value?.first ?? null, season.value?.last ?? null).from);
const recentDays = computed(() => daysBetween(span.value.from, span.value.to));
const recentSpotted = computed(() => (season.value ? withPicked(spottedIn(season.value, recentDays.value), group.value, groupName.value) : []));
const recentSum = computed(() => (season.value ? recentTotals(season.value, recentDays.value) : { all: 0, deer: null, others: 0 }));
const recentList = computed<DayCard[]>(() => (season.value ? recentCards(season.value, recentDays.value, group.value) : []));
/** The span, oldest to newest: "Nov 3 – Nov 16". */
const recentSpan = computed(() => fmtSpan(span.value.from, span.value.to, today.value));
const recentHead = computed(() => {
  const n = recentList.value.length,
    t = recentSum.value,
    v = (k: number, w = '') => `${k} ${w}visit${k === 1 ? '' : 's'}`;
  if (group.value !== 'all') return n ? `${groupName.value} · ${v(n)}` : `No ${word.value} in ${rangeWords(rangeId.value)}`;
  if (t.deer === null) return `${v(n)}, all animals`;
  return `${t.deer ? v(t.deer, 'deer ') : 'No deer visits'}${t.others ? ` · ${v(t.others, 'other animal ')}` : ''}`;
});
const recentNote = computed(() =>
  photos.value ? 'Newest first. Tap a photo to see it large.' : `Newest first. ${canSeePhotos(pairing.value) && photosNeedApp() ? WEB_PHOTOS_NOTE : 'Photos aren’t shared with this key.'}`,
);
/** The cards on screen, by day (newest first), each with its heading. */
const recentShown = computed(() => {
  const out: { day: string; cards: DayCard[] }[] = [];
  for (const c of recentList.value.slice(0, shownCount.value)) {
    const d = c.start.slice(0, 10);
    if (out[out.length - 1]?.day !== d) out.push({ day: d, cards: [] });
    out[out.length - 1].cards.push(c);
  }
  return out;
});
const recentVisible = computed(() => recentShown.value.flatMap((x) => x.cards));
function pickView(v: 'calendar' | 'range') {
  if (v === view.value) return;
  view.value = v;
  closeSheets();
  fresh();
  showInAddress();
}
/** A range: one tap, its list at once (Custom starts on the days shown, then its From and To change it). */
function pickRange(r: SeasonRange) {
  if (r === rangeId.value && view.value === 'range') return;
  if (r === 'custom') custom.value = { ...span.value };
  rangeId.value = r;
  view.value = 'range';
  closeSheets();
  fresh();
  showInAddress();
}
function setCustom(which: 'from' | 'to', v: string) {
  if (!v || v === span.value[which]) return;
  custom.value = { ...span.value, [which]: v };
  closeSheets();
  fresh();
  showInAddress();
}
/**
 * The view in the address (?range=30, ?view=calendar), so a link or a reload opens it. Replaced in place: no new
 * history entry, no navigation (the router isn't asked, so nothing on screen is drawn again).
 */
function showInAddress() {
  if (typeof window === 'undefined' || !/\/forecast\/season\/?$/.test(window.location.pathname)) return;
  const q = new URLSearchParams(window.location.search);
  for (const k of ['view', 'range', 'from', 'to', 'day']) q.delete(k);
  for (const [k, v] of Object.entries(seasonViewQuery(view.value, rangeId.value, span.value))) q.set(k, v);
  try {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q}${window.location.hash}`);
  } catch {
    /* an address the browser won't take: the view still shows */
  }
}
/** A day of the range on the calendar (its month, that day picked). */
async function showDay(d: string) {
  view.value = 'calendar';
  showInAddress();
  closeSheets();
  const r = range.value;
  if (r) calMonth.value = Math.min(r.max, Math.max(r.min, monthOf(d)));
  await pickDay(d);
  fresh();
  await nextTick();
  panel.value?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
}

/** The cards of the view on screen: the day's, or the last 14 days'. */
const listCards = computed(() => (view.value === 'range' ? recentList.value : cards.value));
const shownCards = computed(() => (view.value === 'range' ? recentVisible.value : visible.value));
/**
 * The next page of cards as the list nears its end (a long range or a busy day), with no tap; "Show more" stays for
 * keyboards and screen readers. Watched again after each page, in case its end is still in sight.
 */
const moreAt = ref<HTMLElement | null>(null);
let moreObs: IntersectionObserver | null = null;
function showMore() {
  if (shownCount.value >= listCards.value.length) return;
  shownCount.value += PAGE;
  void nextTick(() => {
    const el = moreAt.value;
    if (moreObs && el) (moreObs.unobserve(el), moreObs.observe(el));
  });
}
watch(moreAt, (el, old) => {
  if (typeof IntersectionObserver === 'undefined') return;
  moreObs ??= new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && showMore(), { rootMargin: '800px 0px' });
  if (old) moreObs.unobserve(old);
  if (el) moreObs.observe(el);
});
const withPhotos = computed(() => (photos.value ? listCards.value.filter((c) => c.photo != null) : []));

/** Another day, animal or view: its list starts at its first page. The cards and their photos stay as they are. */
function fresh() {
  shownCount.value = PAGE;
}
/** Other cameras, or another key: every card and photo starts over. */
function restart() {
  urls.clear();
  urls = new PhotoUrls(4, THUMBS_KEPT);
  gen.value++;
  shownCount.value = PAGE;
}
/** The day the month opens on, unless one was tapped in it: today, else the latest day with visits. */
function settleDay() {
  const s = season.value,
    m = calMonth.value;
  if (!s || m === null) return;
  if (!dayPicked.value || !day.value || monthOf(day.value) !== m) {
    const on = new Set(Object.keys(s.covered).filter((d) => s.covered[d] > 0));
    let st = startDay(m, today.value, new Set(Object.keys(counts.value.visits)), on);
    // none of the picked animal this month: the day All would open on, which says there's none of it
    if (!st.auto && group.value !== 'all') st = { day: startDay(m, today.value, new Set(Object.keys(anyCounts.value.visits)), on).day, auto: '' };
    day.value = st.day;
    auto.value = st.auto;
    dayPicked.value = false;
  }
}
function goMonth(k: number) {
  const r = range.value;
  if (!r) return;
  const next = Math.min(r.max, Math.max(r.min, k));
  if (next === calMonth.value) return;
  calMonth.value = next;
  dayPicked.value = false;
  closeSheets();
  settleDay();
  fresh();
}
const pickYear = (y: number) => goMonth(y * 12 + ((calMonth.value ?? thisMonth.value) % 12));
const panel = ref<HTMLElement | null>(null);
async function pickDay(d: string) {
  if (d === day.value && dayPicked.value) return;
  const same = d === day.value;
  day.value = d;
  dayPicked.value = true;
  auto.value = '';
  if (!same) {
    closeSheets();
    fresh();
  }
  // bring the day's photos into view when they start low on the screen (a short phone)
  await nextTick();
  const el = panel.value;
  if (el && typeof window !== 'undefined' && el.getBoundingClientRect().top > window.innerHeight * 0.7) el.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
}
function pickGroup(g: 'all' | string) {
  if (g === group.value) return;
  group.value = g;
  groupName.value = g === 'all' ? '' : (season.value?.names[g] ?? g);
  // the day shown stays the one shown, now that an animal was picked for it
  if (day.value) (dayPicked.value = true), (auto.value = '');
  closeSheets();
  fresh();
}
const fixFrom = (c: DayCard) => (c.group === 'deer_all' ? null : c.group);
const fixWas = (c: DayCard) => `${badge(c)} · ${cardTime(c)}`;
const fixTop = computed(() => !!fixing.value && !shownCards.value.some((c) => c.key === fixing.value!.key));
function toggleFix(c: DayCard) {
  fixes.failed.delete(c.key);
  offer.value = null;
  fixing.value = fixing.value?.key === c.key ? null : { key: c.key, card: c };
}
/** The season log again, quietly, for the fixes (no loading state, the cards and their photos stay); null on failure. */
async function quietSeason() {
  if (!pairing.value || !allowed.value) return null;
  return getSeason(pickedSelection());
}
const fixes = useSeasonFixes(
  season,
  quietSeason,
  (key) => shownCards.value.some((c) => c.key === key) || !!viewer.value?.items.some((x) => x.key === key),
);
/** The card before this one on screen (null: it's the first). */
function before(key: string) {
  const i = shownCards.value.findIndex((c) => c.key === key);
  return i > 0 ? shownCards.value[i - 1].key : null;
}
const offerTop = computed(() => !!offer.value && !offer.value.inside && !shownCards.value.some((c) => c.key === offer.value!.after));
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
/** The log again, quietly: now, and once more when the server has had a moment to count the photos again. */
function catchUp() {
  for (const ms of [0, 4000])
    setTimeout(async () => {
      const was = season.value;
      if (!was || fixes.saving.size) return;
      const fresh = await quietSeason().catch(() => null);
      if (fresh && season.value === was && !fixes.saving.size) season.value = fresh;
    }, ms);
}
/** "Whole photo" in the offer: the viewer, only to look (the offer stays as it is behind it). */
function openSame(i: number) {
  const items = (offer.value?.same.photos ?? []).map((x) => ({ id: x.photo_id, key: `same|${x.det_id}`, caption: `${fmtDay(x.ts.slice(0, 10))} · ${fmtClock(x.ts)}` }));
  viewer.value = { items, start: i };
}
function closeViewer() {
  viewer.value = null;
  if (offer.value) offer.value.inside = false; // not answered in the viewer: it's in the list
}
/**
 * A fix is saved: when the server has found more photos of the same thing, offer them, if the owner is still on the
 * list they fixed it in and isn't fixing the next one.
 */
async function offerSame(r: Correction, at: number, key: string, after: string | null, inside: () => boolean, photo?: number) {
  const same = await waitForSame(r, () => at === moved);
  if (same && !fixing.value) offer.value = { same, key, after, inside: inside(), photo };
}
/** Picked in the picker under card c: shown on it at once, saved in the background. */
function picked(c: DayCard, p: FixPick) {
  fixing.value = null;
  const after = before(c.key);
  const at = moved;
  if ('photo_id' in p.target && (c.photos ?? 1) > 1) {
    // "Only this photo" of a longer visit: the rest of it stays what it was, which takes the visit's own photos
    const visit = reactive(visitOf(c)) as CardVisit;
    fixPhoto(c.key, visit, p.target.photo_id, p, { saved: (r) => void offerSame(r, at, c.key, after, () => false) });
    void getVisitPhotos(c).then((ps) => {
      if (!fixes.saving.has(c.key)) return; // saved by now: the server's own log is on its way
      visit.photos = ps;
      fixes.redraw();
    }, () => {});
    return;
  }
  fixes.fix(c.key, { group: pickedGroup(p, c.group), start: c.start, cameras: c.cameras }, p, {
    saved: (r) => void offerSame(r, at, c.key, after, () => false),
  });
}
/** A card's visit, for the viewer (its photos come when it's opened). */
const visitOf = (c: DayCard): CardVisit => ({ card: c, photos: null, partial: false, allDeer: !!season.value && hasAllDeer(season.value, c) });
const fixPhoto = (key: string, visit: CardVisit, id: number, p: FixPick, more: FixHooks) => fixOnePhoto(fixes, key, visit, id, p, more);
/** The card of this visit as it's on screen now (its start can move when its first photo is fixed). */
function cardOf(item: ViewerItem): DayCard | undefined {
  const c = item.visit!.card,
    deer = (x: DayCard) => !!x.kinds;
  return (
    listCards.value.find((x) => x.key === item.key) ??
    listCards.value.find((x) => (deer(c) ? deer(x) : x.group === c.group) && x.start <= c.end && x.end >= c.start && x.cameras.some((k) => c.cameras.includes(k)))
  );
}
/**
 * Picked in the photo viewer: the same, on that photo's own card (another animal in the same photo has a card of its
 * own), and the viewer's caption follows. Once saved, "Wrong animal?" again fixes exactly that fix again.
 */
function pickedInViewer(item: ViewerItem, p: FixPick, photo?: number) {
  const f = item.fix;
  if (!f) return;
  if (photo !== undefined && item.visit) {
    item.key = cardOf(item)?.key ?? item.key;
    const [after, at] = [before(item.key), moved];
    offer.value = null;
    fixPhoto(item.key, item.visit, photo, p, {
      saved: (r) => void offerSame(r, at, item.key, after, () => !!viewer.value?.items.some((x) => x.key === item.key), photo),
    });
    return;
  }
  const same = (x: DayCard) => x.photo === item.id && x.group === f.at.group;
  const c = listCards.value.find((x) => x.key === item.key && same(x)) ?? listCards.value.find(same);
  if (c) (item.key = c.key), (f.at = { group: c.group, start: c.start, cameras: c.cameras });
  const was = { caption: item.caption, fix: { ...f } };
  const animal = p.group !== 'none' && p.group !== 'people';
  const after = before(item.key);
  const at = moved;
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
      void offerSame(r, at, item.key, after, () => !!viewer.value?.items.some((x) => x.key === item.key));
    },
  });
}
function open(c: DayCard) {
  const items = withPhotos.value.map((x) => ({
    id: x.photo as number,
    key: x.key,
    ts: x.start,
    caption: `${x.name} · ${fmtDay(x.start.slice(0, 10))} · ${cardTime(x)} · ${camNames(x)}`,
    // from the card's own group, "All deer" too: other animals in the photo stay as they are
    fix: fixable.value
      ? { target: { photo_id: x.photo as number, from: x.group }, from: fixFrom(x), was: fixWas(x), at: { group: x.group, start: x.start, cameras: x.cameras } }
      : undefined,
    // a server that says how many photos each visit has: all of them can be looked at (an older one: the card's own)
    ...(x.photos !== undefined ? { visit: visitOf(x) } : {}),
  }));
  const start = withPhotos.value.findIndex((x) => x.key === c.key);
  if (start >= 0) viewer.value = { items, start };
}

/** The camera (or property) the screen was opened for, from a linked spot or the Forecast screen: applied once. */
function applyRoute() {
  const q = route?.query ?? {};
  const camera = typeof q.camera === 'string' && q.camera ? q.camera : undefined;
  const pid = Number(q.property);
  const propertyId = q.property !== undefined && Number.isInteger(pid) ? pid : undefined;
  const key = `${propertyId ?? ''}|${camera ?? ''}`;
  if (key === applied) return;
  applied = key;
  if (camera === undefined && propertyId === undefined) return;
  Object.assign(forecastPick, { propertyId, cameraId: camera, mix: undefined });
}

async function load() {
  if (!pairing.value || !allowed.value) return;
  loading.value = true;
  err.value = null;
  try {
    let s: Season;
    try {
      s = await getSeason(pickedSelection());
    } catch (e) {
      // a camera or property this key may no longer see (or that was removed): back to all cameras
      if (!(e instanceof HttpError && (e.status === 403 || e.status === 404) && pickedSelection())) throw e;
      clearPick();
      s = await getSeason(undefined);
    }
    season.value = s;
    today.value = serverToday(s.tz);
    offline.value = false;
    refused.value = null;
    const r = s.first ? calRange(s.first, s.last, today.value) : null;
    if (r && (calMonth.value === null || calMonth.value < r.min || calMonth.value > r.max)) calMonth.value = Math.min(r.max, Math.max(r.min, monthOf(today.value)));
    settleDay();
    // the same server, key and cameras again (after a fix, or pull to refresh): the cards update in place
    const from = `${pairing.value?.url}|${pairing.value?.token}|${JSON.stringify(pickedSelection() ?? null)}`;
    if (from !== shownFor) restart();
    shownFor = from;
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

/** Forget what was shown: each visit starts afresh on this month (another key may be paired by now), nothing kept in memory. */
function forget() {
  mixing.value = false;
  viewer.value = null;
  closeSheets();
  fixes.reset();
  urls.clear();
  shownFor = null;
  season.value = null;
  calMonth.value = null;
  day.value = null;
  dayPicked.value = false;
  auto.value = '';
  group.value = 'all';
  groupName.value = '';
  view.value = 'range';
  rangeId.value = '14';
  custom.value = {};
  err.value = null;
  offline.value = false;
  refused.value = null;
}

onIonViewWillEnter(async () => {
  forget();
  if (!forecastServer.loaded) await loadPairing();
  applyRoute();
  // Last 14 days, unless the link names a range or the calendar (?range=30, ?view=calendar; the old ?view=recent: 14 days)
  const v = parseSeasonView(route?.query ?? {});
  view.value = v.view;
  rangeId.value = v.range;
  custom.value = v.range === 'custom' ? { from: v.from, to: v.to } : {};
  // the key's scopes may have changed on the server (photos turned on or off): ask again, quietly
  if (pairing.value) await refreshRole().catch(() => {});
  await load();
  // opened for one day (a line of the Forecast screen's chart): that day on the calendar
  const d = route?.query?.day;
  if (season.value && typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today.value) await showDay(d);
});
onIonViewDidLeave(forget);
onBeforeUnmount(() => {
  closeSheets();
  urls.clear();
  moreObs?.disconnect();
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
    <div v-if="photos && guest && photoNotice(pairing)" class="banner notice" role="note" data-test="photos-notice"><MdiIcon name="image-outline" :size="18" /> <span>{{ photoNotice(pairing) }}</span></div>

    <div v-if="!pairing" class="pad muted">No forecast server paired.</div>
    <div v-else-if="!allowed" class="pad muted">This key doesn't include the season log. That's up to the server's owner.</div>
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
        <!-- no page heading on a range: the switch's picked chip and the span under it already say it -->
        <h2 v-if="view === 'calendar'" class="title" data-test="season-title">{{ photos ? 'Photos' : 'Visits' }} by day</h2>
        <!-- the forecast's one Cameras picker (the Forecast screen shows the same choice), at the top as on the web app -->
        <label v-if="cams.length >= 2" class="pick cams" data-test="cams">
          <span class="cam-word">Cameras:</span>
          <select :value="mixing ? 'mix' : camValue" aria-label="Cameras (the whole forecast follows this)" :title="camTitle" :class="{ picked: camPicked }" data-test="pick-cameras" @change="pickCameras(($event.target as HTMLSelectElement).value)">
            <option value="all">{{ camAll }}</option>
            <template v-for="g in camGroups" :key="g.label ?? '-'">
              <optgroup v-if="g.label" :label="g.label">
                <option v-for="o in g.opts" :key="o.value" :value="o.value" :title="o.title">{{ o.label }}</option>
              </optgroup>
              <template v-else>
                <option v-for="o in g.opts" :key="o.value" :value="o.value" :title="o.title">{{ o.label }}</option>
              </template>
            </template>
            <option v-if="cams.length > 2" value="mix">{{ forecastPick.mix ? camTitle : 'Pick cameras…' }}</option>
          </select>
        </label>
        <CameraMix v-if="mixing" class="mixbox" :cameras="cams" :properties="season.properties" :selection="pickedSelection()" @pick="pickMix" @cancel="mixing = false" />
        <div v-if="camPicked && !mixing" class="camsnote" data-test="cams-note">
          <span>Showing {{ camTitle }} only.</span>
          <button v-if="forecastPick.mix" type="button" class="link" data-test="mix-change" @click="mixing = true">Change</button>
          <button type="button" class="link" data-test="all-cameras" @click="pickCameras('all')">Show all cameras</button>
        </div>
        <!-- the ways to look, each one tap: a range of days as one list (Last 14 days to start), or a month's calendar -->
        <div class="viewsw" role="group" aria-label="Show" data-test="view-switch">
          <UiChip
            v-for="r in RANGES"
            :key="r.id"
            :label="r.label"
            :active="view === 'range' && rangeId === r.id"
            :aria-pressed="view === 'range' && rangeId === r.id"
            :data-test="`range-${r.id}`"
            @click="pickRange(r.id)"
          />
          <UiChip label="Calendar" :active="view === 'calendar'" :aria-pressed="view === 'calendar'" data-test="view-calendar" @click="pickView('calendar')" />
        </div>
        <div v-if="view === 'range'" class="panel recent" data-test="recent">
          <!-- Custom: From and To, each change shows its days at once (no Apply step) -->
          <div v-if="rangeId === 'custom'" class="customrange" data-test="custom-range">
            <label class="pick">
              <span class="cap">From</span>
              <input type="date" :value="span.from" :min="logStart" :max="span.to" aria-label="From" data-test="custom-from" @change="setCustom('from', ($event.target as HTMLInputElement).value)" />
            </label>
            <label class="pick">
              <span class="cap">To</span>
              <input type="date" :value="span.to" :min="span.from" :max="seasonSpan.to" aria-label="To" data-test="custom-to" @change="setCustom('to', ($event.target as HTMLInputElement).value)" />
            </label>
          </div>
          <h3 class="paneltitle" data-test="recent-title">{{ recentSpan }} · {{ camTitle }}</h3>
          <template v-if="recentList.length || group !== 'all'">
            <AnimalChips :items="recentSpotted" :all="recentSum.all" :picked="group" :period="rangeWords(rangeId)" test="recent-pills" @pick="pickGroup" />
            <div class="daycap">
              <h4 data-test="recent-head">{{ recentHead }}</h4>
              <p v-if="recentList.length" class="note" data-test="recent-note">{{ recentNote }}</p>
              <UiButton v-else class="allbtn" title="All animals" kind="secondary" icon="paw" data-test="recent-all-animals" @click="pickGroup('all')" />
            </div>
            <div class="recentlist" :key="gen">
              <SameOfferPanel v-if="offerTop" :offer="offer!.same" can-open @close="offer = null" @open="openSame" @clear="clearPicked" />
              <FixAnimalSheet
                v-if="fixing && fixTop"
                :target="{ card: { group: fixing.card.group, start: fixing.card.start, end: fixing.card.end, cameras: fixing.card.cameras } }"
                :from="fixFrom(fixing.card)"
                :was="fixWas(fixing.card)"
                :most="fixing.card.most"
                :kinds="fixing.card.kinds"
                :photo="photos ? fixing.card.photo : null"
                what="This visit"
                @close="fixing = null"
                @pick="(p) => picked(fixing!.card, p)"
              />
              <section v-for="g in recentShown" :key="g.day" class="rday" data-test="recent-day">
                <div class="rdayhead">
                  <h4>{{ fmtDay(g.day) }}{{ g.day === today ? ' (today)' : '' }}</h4>
                  <button type="button" class="link" data-test="recent-see-day" :aria-label="`See this day, ${fmtDay(g.day)}, on the calendar`" @click="showDay(g.day)">See this day</button>
                </div>
                <div class="gallery">
                  <template v-for="c in g.cards" :key="c.key">
                    <SeasonShot
                      :card="photos ? c : { ...c, photo: null }"
                      :urls="urls"
                      :named="group === 'all'"
                      :cameras="camNames(c)"
                      :guest="guest"
                      :fixable="fixable"
                      :fixing="fixing?.key === c.key"
                      :saving="fixes.saving.has(c.key)"
                      :failed="fixes.failed.get(c.key)?.text"
                      @retry="fixes.failed.get(c.key)?.retry()"
                      @open="open(c)"
                      @fix="toggleFix(c)"
                    />
                    <FixAnimalSheet
                      v-if="fixing && fixing.key === c.key"
                      :target="{ card: { group: c.group, start: c.start, end: c.end, cameras: c.cameras } }"
                      :from="fixFrom(c)"
                      :was="fixWas(c)"
                      :most="c.most"
                      :kinds="c.kinds"
                      :photo="photos ? c.photo : null"
                      what="This visit"
                      @close="fixing = null"
                      @pick="(p) => picked(c, p)"
                    />
                    <SameOfferPanel v-if="offer && !offer.inside && offer.after === c.key" :offer="offer!.same" can-open @close="offer = null" @open="openSame" @clear="clearPicked" />
                  </template>
                </div>
              </section>
            </div>
            <div v-if="recentList.length > recentVisible.length" ref="moreAt" class="more">
              <UiButton
                :title="`Show ${Math.min(PAGE, recentList.length - recentVisible.length)} more (${recentList.length - recentVisible.length} left)`"
                kind="secondary"
                data-test="recent-more"
                @click="showMore"
              />
            </div>
          </template>
          <template v-else>
            <h4 class="daycap" data-test="recent-empty">No animal visits in {{ rangeWords(rangeId) }}</h4>
            <p class="note pad-x">The cameras may have been running but caught no animals, or the latest photos haven’t been added yet.</p>
            <div class="acts near">
              <UiButton v-if="rangeId !== 'season'" title="Whole season" kind="secondary" data-test="recent-to-season" @click="pickRange('season')" />
              <UiButton title="Open the calendar" kind="secondary" icon="calendar-month-outline" data-test="recent-to-calendar" @click="pickView('calendar')" />
              <UiButton v-if="camPicked" title="Show all cameras" kind="secondary" @click="pickCameras('all')" />
            </div>
          </template>
        </div>
        <div v-else-if="!range || calMonth === null" class="pad muted" data-test="season-empty">
          No photos yet. {{ guest ? '' : 'Add photos to your server and they show up here, a square for each day.' }}
        </div>
        <template v-else-if="view === 'calendar'">
          <UiCols>
            <!-- the month: month and year pickers, then ‹ and ›, with "This month" or the way back to it between them -->
            <div class="calnav" role="group" aria-label="Month to show" data-test="month-nav">
              <div class="navrow">
                <label class="pick month">
                  <span class="cap">Month</span>
                  <select :value="calMonth" aria-label="Month" data-test="pick-month" @change="goMonth(Number(($event.target as HTMLSelectElement).value))">
                    <option v-for="o in monthOptions" :key="o.k" :value="o.k" :disabled="o.disabled">{{ o.label }}</option>
                  </select>
                </label>
                <label class="pick year">
                  <span class="cap">Year</span>
                  <select :value="year" aria-label="Year" data-test="pick-year" @change="pickYear(Number(($event.target as HTMLSelectElement).value))">
                    <option v-for="y in years" :key="y" :value="y">{{ y }}{{ yearHas(y) ? '' : ' (none)' }}</option>
                  </select>
                </label>
              </div>
              <div class="navrow2">
                <button type="button" class="step" aria-label="Previous month" :disabled="calMonth <= range.min" data-test="month-prev" @click="goMonth(calMonth - 1)">
                  <MdiIcon name="chevron-left" :size="24" />
                </button>
                <span v-if="calMonth === thisMonth" class="now-tag" data-test="this-month">This month</span>
                <UiButton v-else title="Back to this month" kind="secondary" icon="calendar-month-outline" data-test="back-to-this-month" @click="goMonth(thisMonth)" />
                <button type="button" class="step" aria-label="Next month" :disabled="calMonth >= range.max" data-test="month-next" @click="goMonth(calMonth + 1)">
                  <MdiIcon name="chevron-right" :size="24" />
                </button>
              </div>
            </div>

            <!-- right under the month: everything below it is about the animal picked here -->
            <AnimalChips v-if="monthAll || group !== 'all'" :items="monthSpotted" :all="monthAll" :picked="group" :period="monthName(calMonth)" test="pills" @pick="pickGroup" />

            <h3 class="calhead" data-test="cal-head">Tap a day to see its {{ what }}</h3>
            <p v-if="monthLine" class="note pad-x" data-test="month-line">{{ monthLine }}</p>
            <SeasonCalendar
              :month="calMonth"
              :today="today"
              :selected="day"
              :visits="counts.visits"
              :photos="photos ? counts.photos : {}"
              :any="anyCounts.visits"
              :covered="season.covered"
              :animal="word"
              :most="most"
              :what="what"
              :people="peopleDays"
              @pick="pickDay"
              @month="(k) => goMonth(calMonth! + k)"
            />
            <!-- the key: the color scale, and one line for the gray days (no camera, today or day-shown keys: the count
                 says there are photos, and the card below names the day it shows), like the server's web page (F8) -->
            <div class="legend" aria-label="Color key" data-test="legend">
              <span class="lrow"><span>Visits that day (red = busiest):</span><i v-for="l in legend" :key="l.q" :class="`q${l.q}`">{{ l.label }}</i></span>
              <span class="lrow">
                <span><i class="gapkey" /> Gray = no photos those days</span><span data-test="zero-key"><b class="zerokey">0</b> = camera on, no {{ group === 'all' ? 'animals' : word }}</span>
                <span v-if="peopleShown" data-test="legend-people"><MdiIcon name="walk" :size="15" /> = someone was at a camera</span>
              </span>
            </div>
            <template #more>
              <div ref="panel" class="panel" data-test="day-panel">
                <template v-if="day && caption">
                  <h3 class="paneltitle" data-test="day-title">{{ caption.title }}</h3>
                  <SeasonDayFacts class="dayfacts" :day="day" :season="season" :starts="cards.map((c) => c.start)" />
                  <div class="daycap">
                    <h4 data-test="caption">{{ caption.head }}</h4>
                    <p v-if="caption.note" class="note" data-test="caption-note">{{ caption.note }}</p>
                    <UiButton v-if="group !== 'all' && !cards.length" class="allbtn" title="All animals" kind="secondary" icon="paw" data-test="day-all-animals" @click="pickGroup('all')" />
                    <p v-if="photos && !withPhotos.length && cards.length" class="note">
                      {{ guest ? 'No photos from this day are shared with this key.' : 'No photos of these visits on the server.' }}
                    </p>
                  </div>

                  <div class="gallery" :key="gen">
                    <SameOfferPanel v-if="offerTop" :offer="offer!.same" can-open @close="offer = null" @open="openSame" @clear="clearPicked" />
                    <FixAnimalSheet
                      v-if="fixing && fixTop"
                      :target="{ card: { group: fixing.card.group, start: fixing.card.start, end: fixing.card.end, cameras: fixing.card.cameras } }"
                      :from="fixFrom(fixing.card)"
                      :was="fixWas(fixing.card)"
                      :most="fixing.card.most"
                      :kinds="fixing.card.kinds"
                      :photo="photos ? fixing.card.photo : null"
                      what="This visit"
                      @close="fixing = null"
                      @pick="(p) => picked(fixing!.card, p)"
                    />
                    <template v-for="c in visible" :key="c.key">
                      <SeasonShot
                        :card="photos ? c : { ...c, photo: null }"
                        :urls="urls"
                        :named="group === 'all'"
                        :cameras="camNames(c)"
                        :guest="guest"
                        :fixable="fixable"
                        :fixing="fixing?.key === c.key"
                        :saving="fixes.saving.has(c.key)"
                        :failed="fixes.failed.get(c.key)?.text"
                        @retry="fixes.failed.get(c.key)?.retry()"
                        @open="open(c)"
                        @fix="toggleFix(c)"
                      />
                      <FixAnimalSheet
                        v-if="fixing && fixing.key === c.key"
                        :target="{ card: { group: c.group, start: c.start, end: c.end, cameras: c.cameras } }"
                        :from="fixFrom(c)"
                        :was="fixWas(c)"
                        :most="c.most"
                        :kinds="c.kinds"
                        :photo="photos ? c.photo : null"
                        what="This visit"
                        @close="fixing = null"
                        @pick="(p) => picked(c, p)"
                      />
                      <SameOfferPanel v-if="offer && !offer.inside && offer.after === c.key" :offer="offer!.same" can-open @close="offer = null" @open="openSame" @clear="clearPicked" />
                    </template>
                  </div>
                  <div v-if="cards.length > visible.length" ref="moreAt" class="more">
                    <UiButton :title="`Show ${Math.min(PAGE, cards.length - visible.length)} more (${cards.length - visible.length} left)`" kind="secondary" data-test="more" @click="showMore" />
                  </div>
                </template>
                <template v-else>
                  <h3 class="paneltitle" data-test="no-month">No photos found in {{ monthName(calMonth) }}</h3>
                  <p class="note">
                    No photos came in this month, or they haven’t been added to the server yet.
                  </p>
                  <div class="acts near">
                    <UiButton v-if="nearMonths.prev !== null" :title="`‹ ${monthName(nearMonths.prev)}`" kind="secondary" data-test="near-prev" @click="goMonth(nearMonths.prev)" />
                    <UiButton v-if="nearMonths.next !== null" :title="`${monthName(nearMonths.next)} ›`" kind="secondary" data-test="near-next" @click="goMonth(nearMonths.next)" />
                  </div>
                </template>
              </div>
            </template>
          </UiCols>
        </template>
        <p class="muted foot">
          From your CheapHunter Forecast server, loaded when you open this screen. Nothing here is saved on {{ thisDevice() }}<template v-if="photos">: photos are shown, never stored</template>.
          <template v-if="photos && guest && !canSeePeople(pairing)"> Photos where the server spotted a person or a vehicle are never shared.</template>
        </p>
      </template>
    </template>

    <PhotoViewer v-if="viewer" :items="viewer.items" :start="viewer.start" :guest="guest" :saving="fixes.saving" :failed="fixes.failed" :offer="offer?.inside ? offer : null" :names="season?.names" :cameras="season?.cameras" :thumbs="urls" @clear="clearPicked" @offer-close="offer = null" @close="closeViewer" @fix="pickedInViewer" />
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
  color: var(--ch-danger-ink);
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
.title {
  margin: 16px 16px 0;
  font-size: 18px;
  font-weight: 700;
  color: var(--ch-ink);
}
.calnav {
  margin: 10px 12px 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.navrow {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: 8px;
}
.navrow2 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 46px;
}
.step {
  flex: none;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-card);
  color: var(--ch-ink);
  padding: 0;
}
.step:disabled {
  opacity: 0.35;
}
.pick {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cap {
  font-size: 12px;
  font-weight: 600;
  color: var(--ch-sub);
}
.pick select {
  min-height: 44px;
  width: 100%;
  padding: 0 8px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
  text-overflow: ellipsis;
}
.pick select.picked {
  border: 2px solid var(--ch-brand-ink);
  font-weight: 600;
}
/* the forecast's one Cameras picker: "Cameras:" clear and bold, its drop-down beside it (as on the web app) */
.pick.cams {
  margin: 10px 12px 0;
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.cam-word {
  flex: none;
  font-size: 17px;
  font-weight: 700;
  color: var(--ch-ink);
}
.pick.cams select {
  flex: 1;
  width: 0;
  font-size: 16px;
  font-weight: 600;
}
.now-tag {
  font-size: 13px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--ch-soft-2);
  color: var(--ch-ink);
}
.note.pad-x,
.pad-x {
  margin: 4px 16px 0;
}
.mixbox {
  margin: 8px 16px 0;
}
.camsnote {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 8px;
  margin: 2px 16px 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.link {
  border: 0;
  background: none;
  padding: 0 2px;
  font: inherit;
  font-weight: 600;
  color: var(--ch-brand-ink);
  text-decoration: underline;
  min-height: 44px;
}
.calhead {
  margin: 16px 16px 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--ch-ink);
}
.legend {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 10px 16px 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.lrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}
.lrow i {
  font-style: normal;
}
.legend .q1,
.legend .q2,
.legend .q3,
.legend .q4,
.legend .q5 {
  padding: 1px 7px;
  border-radius: 6px;
  font-weight: 600;
}
.q1 {
  background: #2f6fcf;
  color: #fff;
}
.q2 {
  background: #9fd0f0;
  color: #111;
}
.q3 {
  background: #f7d443;
  color: #111;
}
.q4 {
  background: #f58533;
  color: #111;
}
.q5 {
  background: #c9281c;
  color: #fff;
}
.zerokey {
  font-weight: 400;
  font-size: 14px;
}
.allbtn {
  margin-top: 12px;
}
.gapkey {
  display: inline-block;
  width: 18px;
  height: 14px;
  vertical-align: middle;
  border-radius: 3px;
}
.gapkey {
  background: repeating-linear-gradient(45deg, var(--ch-soft-2), var(--ch-soft-2) 4px, transparent 4px, transparent 8px);
  box-shadow: inset 0 0 0 1px var(--ch-line);
}
.panel {
  margin: 18px 0 0;
  padding-top: 4px;
  border-top: 1px solid var(--ch-line);
  scroll-margin-top: 8px;
}
.paneltitle {
  margin: 12px 16px 0;
  font-size: 17px;
  font-weight: 700;
  color: var(--ch-ink);
}
.panel > .note {
  margin: 6px 16px 0;
}
.dayfacts {
  margin: 6px 16px 0;
}
.near {
  margin: 12px 16px 0;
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
.viewsw {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 12px 0;
}
.panel.recent {
  margin-top: 12px;
}
.customrange {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin: 12px 16px 0;
}
.customrange .pick {
  flex: 1 1 140px;
}
.customrange input {
  width: 100%;
  min-height: 44px;
  padding: 0 8px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
}
.rday {
  margin: 14px 0 0;
}
.rdayhead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  column-gap: 8px;
  margin: 0 16px;
}
.rdayhead h4 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  color: var(--ch-ink);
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
