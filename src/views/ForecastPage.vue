<script setup lang="ts">
import { IonRefresher, IonRefresherContent, onIonViewDidLeave, onIonViewWillEnter, useBackButton } from '@ionic/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref, toRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import ForecastConnectChoices from '../components/ForecastConnectChoices.vue';
import SavedCopyBanner from '../components/SavedCopyBanner.vue';
import BestSitCard from '../components/BestSitCard.vue';
import DayChance from '../components/DayChance.vue';
import DayFacts from '../components/DayFacts.vue';
import DeerTimes from '../components/DeerTimes.vue';
import HourChances from '../components/HourChances.vue';
import MoonWeather from '../components/MoonWeather.vue';
import MovingTimes from '../components/MovingTimes.vue';
import WeekAhead from '../components/WeekAhead.vue';
import AppPage from '../components/ui/AppPage.vue';
import WeatherCredit from '../components/WeatherCredit.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiCols from '../components/ui/UiCols.vue';
import UiSection from '../components/ui/UiSection.vue';
import VisitForm from '../components/VisitForm.vue';
import WeekDayHours from '../components/WeekDayHours.vue';
import { showAlert, toast } from '../composables/dialogs';
import { confirmInsecure } from '../composables/insecurePrompt';
import { useDialogFocus } from '../composables/dialogFocus';
import { useNav } from '../composables/nav';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import {
  animalHours, animalOrder, bestWindows, cachedForecast, cachedProperties, camerasIn, canSeeActivity, clearPick, forecastPick, selectionFor, dayRows, explainError, fmtWindow, forecastServer, getProperties, getStatus,
  gridHourLabel, isConnectionFailure, isRefused, UNREACHABLE, loadForecast, loadPairing, localIso, logVisit, PairingCanceled, parseLocal, recheckConnection, refreshRole,
  DowngradeBlocked, accuracyNote, fitHint, fitNote, takenDownSupported, cameraEventsSupported, eventKinds, locationBanner, locationMissing, noPctLabel, notesWithoutFit, openServerSettings, pctNote, recentNote, recordNote, recordPeriod, windowPct, windowReason, sitWords, statusMessage, waitingForCameraNote, upcomingWindows, upgradeToHttpsInBackground, usesHttp, weatherByHour, type DayRow, type ForecastResult, type ForecastWindow,
  type Heat, type Selection, type ServerProperty, type ServerStatus, type VisitKind,
} from '../lib/forecastServer';
import { HttpError, InsecureRefused } from '../lib/platform/http';
import { savedAtLabel } from '../lib/savedCopy';
import { OFFLINE_MESSAGE, percent } from '../lib/serverStorage';
import { allLabel, cameraPickGroups, cameraPickValue, mixLabel, parseCameraPick } from '../lib/cameraPick';
import CameraMix from '../components/CameraMix.vue';
import { chartDays, dayOrder, hasFacts, hourLines, lastDaylight, loadDayOrder, middayLine, moonOf, movingTitle, noCounts, partLines, sentence, setDayOrder, throughLine, timesTitle, weatherLines, weekLines } from '../lib/deerTimes';
import { conditionsOf } from '../lib/moonWeather';
import { dayChanceOf, setupChangedNote } from '../lib/accuracy';
import { chartsSupported, freshnessOf, hourlyFor, hourlyOf, recalibratingOf } from '../lib/hourly';
import { savedWords } from '../lib/visitLog';
import { sitLinkAt } from '../lib/plainWords';
import { canSeePhotos } from '../lib/serverPhotos';
import { canSavePhotos, canSeeGallery, withoutForecast } from '../lib/shareAccess';
import { openExternal } from '../lib/platform/share';
import { dismissedUpdate, dismissUpdate, howToUpdateUrl, updateInfo, visibleUpdateLine } from '../lib/serverUpdates';
import { useImportWatcher } from '../composables/importWatch';

const { push } = useNav();
const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');
/** A photo copy on the server right now (admin only, while this screen is open), for the banner. */
const imports = useImportWatcher({ withStorage: false }).state;
const importLabel = computed(() => {
  const p = imports.active ? percent(imports.active) : null;
  return p ? `Importing photos: ${p}` : 'Importing photos…';
});

const result = ref<ForecastResult | null>(null);
const loading = ref(false);
const err = ref<string | null>(null);
const keyRefused = ref(false);
const properties = ref<ServerProperty[] | null>(null);
/** The property and camera picked: the same choice as the Season log's Cameras picker (forecastPick). */
const propertyId = toRef(forecastPick, 'propertyId');
/** One camera picked within the property (or all properties); undefined: all of them. */
const cameraId = toRef(forecastPick, 'cameraId');
/** Several cameras checked one by one ("Pick cameras…"); undefined otherwise. */
const mix = toRef(forecastPick, 'mix');
const animal = ref<string>('');
const status = ref<ServerStatus | null>(null);
const logging = ref(false);
/** The last failure (or the reason a saved copy is shown), to offer the right action. */
const cause = ref<unknown>(null);
const rechecking = ref(false);

const selection = computed<Selection | undefined>(() => selectionFor(propertyId.value, cameraId.value, mix.value));
/** Every camera this key can see, at every property: the Cameras picker shows when there's a choice to make. */
const allCameras = computed(() => camerasIn(properties.value));
/**
 * The page's one "Cameras:" picker, as on the web app: everything, each property and each camera in one drop-down
 * (the Season log shows the same choice). Two cameras with the same name also show their folder.
 */
const camGroups = computed(() => cameraPickGroups(properties.value ?? [], allCameras.value, propertyId.value));
const camAll = computed(() => allLabel(camGroups.value));
const camValue = computed(() => cameraPickValue(propertyId.value, cameraId.value, mix.value));
const camPickShown = computed(() => allCameras.value.length > 1);
const showActivity = computed(() => canSeeActivity(pairing.value));
const fc = computed(() => result.value?.forecast ?? null);
const animals = computed(() => (fc.value ? animalOrder(fc.value) : []));
const multiProperty = computed(() => (fc.value?.properties?.length ?? 0) > 1);
/** The phone's clock as of the last load: hours and windows before it are grayed out or left out. */
const now = ref(new Date());
const windows = computed(() => (fc.value && animal.value ? upcomingWindows(bestWindows(fc.value, animal.value), now.value).slice(0, 5) : []));
/** What the cameras saw, as plain counts (newer servers); an older server's best-sit cards show instead. */
const facts = computed(() => hasFacts(current.value));
const parts = computed(() => (facts.value ? partLines(current.value?.odds) : []));
/** The last 14 days' visits: only for a key that may see when animals came (the server leaves them out otherwise). */
const times = computed(() => (facts.value && showActivity.value ? chartDays(current.value?.recent, current.value?.name) : null));
const lastSeen = computed(() => (times.value ? lastDaylight(current.value?.last_daylight) : null));
/** How often it came by moon and weather, for the cameras and animal picked. */
const byMoon = computed(() => (facts.value ? conditionsOf(current.value?.conditions, current.value?.name) : null));
/** The chance of a visit in a day (a forecast), apart from the counts; and what changed at the cameras lately. */
const dayChance = computed(() => (facts.value ? dayChanceOf(current.value?.day_chance, current.value?.day_note) : null));
const recalibrating = computed(() => recalibratingOf(fc.value));
const changedNote = computed(() => (recalibrating.value ? null : setupChangedNote(fc.value?.setup_changed)));
/** How new each property's photos are (the owner only). */
const fresh = computed(() => (admin.value ? freshnessOf(fc.value, propertyId.value) : []));
/** The server takes the camera events, and has the coverage and the check. */
const events = computed(() => cameraEventsSupported(fc.value));
/** The coming days' weather and light, at the property the days are shown for. */
const week = computed(() => {
  if (!facts.value) return [];
  const own = gridTabs.value ? fc.value?.properties?.find((p) => p.property_id === gridPropertyId.value)?.animals?.[animal.value]?.days : undefined;
  return weekLines(Array.isArray(own) ? own : current.value?.days, now.value);
});
/** One of those days opened: its facts, in the list's place. */
const factDay = computed(() => (facts.value ? (week.value.find((d) => d.date === openDate.value) ?? null) : null));
const factDetails = computed(() => {
  const d = factDay.value;
  if (!d) return null;
  const block = fc.value?.properties?.find((p) => p.property_id === gridPropertyId.value);
  const own = gridTabs.value ? block?.animals?.[animal.value]?.by_hour : undefined;
  const hours = block?.hours?.length ? block.hours : fc.value?.hours;
  const i = week.value.indexOf(d);
  return {
    prev: week.value[i - 1] ?? null, next: week.value[i + 1] ?? null, moon: moonOf(hours, d.date),
    weather: weatherLines(hours, d.date, d.span), hours: hourLines(Array.isArray(own) ? own : current.value?.by_hour, d.span),
  };
});
/**
 * The week grid shows one property at a time. The Cameras picker rules it (as on the web app): on "All properties"
 * (a forecast with several properties) the grid has a tab for each; on one property or camera it has a plain
 * heading naming it.
 */
const gridTabs = computed(() => propertyId.value === undefined && !cameraId.value && (fc.value?.properties?.length ?? 0) > 1);
/** The property tab picked on "All properties" (only the grid follows it); null: the best sit's property. */
const gridTab = ref<number | null>(null);
const grid = computed(() => (fc.value && animal.value ? dayRows(animalHours(fc.value, animal.value, gridTabs.value ? gridPropertyId.value : undefined), 7, now.value) : []));
/** The chance in each hour, at the property the days are shown for; its day is the one opened in the week, else the last one looked at. */
const hourly = computed(() => (fc.value && animal.value ? hourlyFor(fc.value, animal.value, gridTabs.value ? gridPropertyId.value : undefined, now.value) : null));
const hourlyDate = ref<string | null>(null);
/** On "All properties" the card stays when only another property has the hours: it says so. */
const hourlyShown = computed(() => hourly.value ?? (gridTabs.value && fc.value?.properties?.some((p) => hourlyFor(fc.value, animal.value, p.property_id, now.value)) ? hourlyOf(null, `No hourly chances for ${gridPropertyName.value ?? 'this property'} yet.`, now.value) : null));
/** ‹ and › on the card: with a day open in the week, that one moves along, so the page is about one day. */
function hourlyDay(date: string) {
  hourlyDate.value = date;
  if (openDate.value && (facts.value ? week.value : grid.value).some((d) => d.date === date)) openDayAt(date);
}
/** The saved copy is shown because the server answered with an error (rather than not at all). */
const serverTrouble = computed(() => cause.value instanceof HttpError);
/**
 * The red banner's words. No answer at all from a server that worked before is no signal or the server being off:
 * say so, and don't send people to doubt an address that's fine ("check the address" is for pairing).
 */
const errText = computed(() => (err.value === UNREACHABLE ? OFFLINE_MESSAGE : err.value));
/** The property the grid shows: the one picked; on "All properties" its tab (at first, the best sit's property). */
const gridPropertyId = computed(() => {
  if (propertyId.value !== undefined) return propertyId.value;
  const blocks = fc.value?.properties ?? [];
  if (gridTabs.value) {
    if (gridTab.value !== null && blocks.some((b) => b.property_id === gridTab.value)) return gridTab.value;
    const top = facts.value ? parts.value[0]?.propertyId : windows.value[0]?.property_id;
    if (top !== undefined && blocks.some((b) => b.property_id === top)) return top;
  }
  return blocks[0]?.property_id ?? properties.value?.[0]?.property_id;
});
const gridPropertyName = computed(
  () => properties.value?.find((p) => p.property_id === gridPropertyId.value)?.name ?? fc.value?.properties?.find((b) => b.property_id === gridPropertyId.value)?.name,
);
/** On one property or camera (with several properties to choose from): the grid's heading, and how to see another. */
const gridHeading = computed(() => {
  if (gridTabs.value || !multiProps.value || (propertyId.value === undefined && !cameraId.value) || !gridPropertyName.value) return null;
  const cam = cameraId.value ? allCameras.value.find((c) => c.camera === cameraId.value)?.name : undefined;
  return cam ? `${gridPropertyName.value} · ${cam}` : gridPropertyName.value;
});
function pickGridTab(id: number) {
  gridTab.value = id;
  closeBubble();
}
/** The tapped hour of the opened day ("date|hour"), or null: its words show under its row (no hover on a phone). */
const gridPick = ref<string | null>(null);
/**
 * The day opened from the grid (its date), or null: the 7 days. A day's row is one big target (its 24 squares are
 * too small to tap one by one); the day opens as finger-sized hour blocks (WeekDayHours) in the grid's place.
 */
const openDate = ref<string | null>(null);
const openDay = computed(() => (openDate.value && !facts.value ? (grid.value.find((d) => d.date === openDate.value) ?? null) : null));
const openIndex = computed(() => (openDay.value ? grid.value.indexOf(openDay.value) : -1));
const openPicked = computed(() => {
  if (!gridPick.value || !openDate.value) return null;
  const [date, hour] = gridPick.value.split('|');
  return date === openDate.value ? Number(hour) : null;
});
watch(openDate, (d) => d && (hourlyDate.value = d));
/** A day's full name: "Today · Fri, Dec 25", "Sat, Dec 26". */
const dayTitle = (date: string) => {
  const long = parseLocal(date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return date === localIso(now.value).slice(0, 10) ? `Today · ${long}` : long;
};
/** The day before or after, for ‹ and ›: "Sat, Dec 26" (null at either end of the week). */
const neighbor = (k: number) => {
  const d = grid.value[openIndex.value + k];
  return d ? parseLocal(d.date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : null;
};
function openDayAt(date: string) {
  if (openDate.value !== date) gridPick.value = null;
  openDate.value = date;
}
/** ‹ and ›: the day before or after, with no hour picked (the best sit's outline stays on its own day). */
function stepDay(k: number) {
  const d = grid.value[openIndex.value + k];
  if (!d) return;
  gridPick.value = null;
  openDate.value = d.date;
}
/** Back to the 7 days, with the day's row on screen and given the focus (the page doesn't jump). */
async function closeDay() {
  const date = openDate.value;
  openDate.value = null;
  closeBubble();
  await nextTick();
  const row = gridEl.value?.querySelector<HTMLElement>(`[data-date="${date}"]`);
  row?.focus?.({ preventScroll: true });
  row?.scrollIntoView?.({ block: 'nearest' });
}
const pickHour = (hour: number | null) => {
  gridPick.value = hour === null || !openDate.value ? null : `${openDate.value}|${hour}`;
  if (hour === null) gridGo.value = [];
};
/** The opened day's hour in plain words (the property's name too, with several). */
const openSays = (h: DayRow['hours'][number]) => hourSays(openDate.value ?? '', h, multiProps.value ? gridPropertyName.value : undefined);
/** An hour is in shooting light unless the server's weather says it isn't. */
const hourLive = (h: DayRow['hours'][number]) => (h.ts ? gridWeather.value.get(h.ts.slice(0, 13))?.shooting_light !== false : true);
// Android Back closes the opened day first, only while this screen is showing (it stays open on another tab)
const pageShown = ref(false);
let dayBack: { unregister: () => void } | null = null;
watch([openDate, pageShown], ([d, shown]) => {
  dayBack?.unregister();
  dayBack = null;
  if (!d || !shown) return;
  const b = useBackButton(150, () => void closeDay()) as unknown;
  dayBack = b && typeof (b as { unregister?: unknown }).unregister === 'function' ? (b as { unregister: () => void }) : null;
});
onUnmounted(() => dayBack?.unregister());
/** The grid property's weather by hour, for the plain words in the bubble. */
const gridWeather = computed(() => weatherByHour(fc.value, gridPropertyId.value));
/** One square in plain words, the same as the web app's bubble: "Fri, Dec 25, 6–7 PM. Best time: 3 times better than usual, about 32%. …" */
const hourSays = (date: string, h: DayRow['hours'][number], property?: string) =>
  gridHourLabel(date, h, { property, usual: current.value?.usual, wx: h.ts ? gridWeather.value.get(h.ts.slice(0, 13)) : undefined, now: now.value });
/** A best sit's odds and weather in plain words, as on the web app's cards. */
const sitSays = (w: ForecastWindow) => sitWords(w.p, current.value?.usual, weatherByHour(fc.value, w.property_id).get(w.start.slice(0, 13)), w.ratio);
/** A best sit's % as shown: the server's own (windowPct), none while its check hasn't found them reliable (show_pct false). */
/** A card's no-% reason: the sit's own pct_reason when the server sends one (newer servers), else the animal's. */
const sitReason = (w: ForecastWindow) => {
  const r = windowReason(w);
  return noPctLabel(fc.value, r !== undefined && current.value ? { ...current.value, pct_reason: r } : current.value);
};
/** Some sit shows a %: one line under the cards says what it means. */
const pctShown = computed(() => windows.value.some((w) => shownPct(w) !== null));
/** The one plain note under the cards when they lead with the last 4 weeks (newer servers). */
const recentLine = computed(() => recentNote(windows.value));
/** Newer servers: whether their numbered notes carry only the cards without a record (the plain note says the rest once). */
const newRecords = computed(() => windows.value.some((w) => 'record_period' in w));
const shownNote = (w: ForecastWindow) => (newRecords.value ? (recordPeriod(w) ? null : recordNote(w)) : recordNote(w));
const shownPct = (w: ForecastWindow) => (current.value?.show_pct === false ? null : windowPct(w));
/** The best sit picked from its card: its two hours ("2026-12-25T07"), outlined in the grid. */
const gridGo = ref<string[]>([]);
const hourKey = (ts?: string) => (ts ? ts.slice(0, 13) : '');
const closeBubble = () => {
  gridPick.value = null;
  gridGo.value = [];
};
/** A tap on a square picks it; a tap on the picked one again closes its bubble (✕ does too). */
watch([animal, propertyId, cameraId, mix], closeBubble);
const gridEl = ref<HTMLElement | null>(null);
const dayEl = ref<HTMLElement | null>(null);
/** A sit's card link by its hour and day ("See this morning ›", "See tomorrow morning ›", "See Saturday evening ›"). */
/** What a past record counts, under it: "days deer came", "days a buck came", "days an animal came" (as on the web app). */
const recordCaption = computed(() => {
  const n = (current.value?.name ?? '').toLowerCase();
  return !n || /^any( animal)?$/.test(n) ? 'days an animal came' : /deer/.test(n) ? 'days deer came' : `days ${/^[aeiou]/.test(n) ? 'an' : 'a'} ${n} came`;
});
const sitSee = (w: ForecastWindow) => sitLinkAt(w.start, localIso().slice(0, 10));
/** A sit's two hours, short ("7–9 AM"; "11 AM–1 PM" across noon), so the day and time fit one line on a phone. */
const sitTime = (w: ForecastWindow) => fmtWindow(w).time.replace(/(\s)(AM|PM) – (\d+(?::\d+)?)\s\2$/, "–$3$1$2").replace(" – ", "–");
const calmMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/**
 * A best-sit card tapped (as on the web app): the grid shows that sit's property (its tab, on "All properties"),
 * opens its day, outlines its two hours, shows the first one's words and brings it on screen (no smooth scroll when
 * the phone asks for reduced motion).
 */
async function goSit(w: ForecastWindow) {
  if (gridTabs.value && w.property_id !== undefined) gridTab.value = w.property_id;
  const first = hourKey(w.start);
  gridGo.value = [first, hourKey(localIso(new Date(parseLocal(w.start).getTime() + 3600e3)))];
  const at = grid.value.flatMap((d) => d.hours.map((h) => ({ d, h }))).find(({ h }) => hourKey(h.ts) === first);
  openDate.value = at ? at.d.date : null;
  gridPick.value = at ? `${at.d.date}|${at.h.hour}` : null;
  await nextTick();
  const cell = dayEl.value?.querySelector<HTMLElement>(`[data-ts="${first}"]`) ?? gridEl.value;
  if (!cell) return;
  cell.focus?.({ preventScroll: true });
  cell.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: calmMotion() ? 'auto' : 'smooth' });
}
const current = computed(() => (fc.value && animal.value ? fc.value.animals[animal.value] : undefined));
// a day that's no longer in the grid (another place picked, a new day): back to the 7 days
watch([grid, week], ([g, w]) => {
  if (openDate.value && !(facts.value ? w : g).some((d) => d.date === openDate.value)) openDate.value = null;
});
/** With no photos yet, the owner also reads what to do next (a guest can't do anything about it). */
const statusNote = computed(() => {
  const s = statusMessage(fc.value?.status);
  if (!s || !admin.value || fc.value?.status !== 'no_data') return s;
  return `${s} Tap ${wide.value ? '' : 'the menu (☰) at the top right, then '}Upload photos${wide.value ? ' at the top' : ''} to send some, or Server to connect the place they are in.`;
});
/** "Set the location": the server's own Settings, opened at Location & time (admin only); the forecast follows. */
const openingLoc = ref(false);
const setLocation = () => fixInSettings('location');
/** The forecast and the status again: what was fixed is no longer asked for. */
const reload = () => void Promise.all([load(), sideLoads()]);
async function fixInSettings(section: string) {
  if (openingLoc.value) return;
  openingLoc.value = true;
  try {
    // the app: back from Server settings, the forecast with the new location follows. The web app: the settings
    // are in a new tab and nothing is set yet, so the forecast is asked for again when this page is looked at again
    if (await openServerSettings(section)) reload();
    else whenBack(reload);
  } catch (e) {
    // the same words as the Server screen for a connection that can't be trusted
    if (e instanceof DowngradeBlocked) await showAlert('Something is wrong with the connection', e.message);
    else await showAlert("Couldn't open the server's settings", explainError(e));
  } finally {
    openingLoc.value = false;
  }
}
/** Run `f` once, the next time this page is looked at again (a tab switched back to). */
let offBack: (() => void) | null = null;
function whenBack(f: () => void) {
  offBack?.();
  const on = () => {
    if (document.visibilityState !== 'visible') return;
    offBack?.();
    f();
  };
  offBack = () => {
    document.removeEventListener('visibilitychange', on);
    offBack = null;
  };
  document.addEventListener('visibilitychange', on);
}
onBeforeUnmount(() => offBack?.());
/** The no-location banner's words: which properties, and only what is true of the sits shown under it. */
const locationNote = computed(() => locationBanner(fc.value, { admin: admin.value, sits: facts.value ? parts.value.length + week.value.length : windows.value.length }));
/** Photos at the top of a storage the server won't read until a camera is picked for them (admin's status only). */
const waitingNote = computed(() => waitingForCameraNote(status.value));
/** Notes, without the "checked through" sentence when it already shows under the best sits. */
const notes = computed(() => notesWithoutFit(fc.value));
/** The server's sentence about photos that aren't in yet (a card not pulled): which day the forecast is checked through. */
const fitLine = computed(() => fitNote(fc.value));
/** The server's hint for the owner under that line ("Took that camera down? Log it…"), as sent. */
const fitHintLine = computed(() => fitHint(fc.value, admin.value && !keyRefused.value));
/** "Took the camera down" is offered only when this server takes it. */
const takenDown = computed(() => takenDownSupported(fc.value));

function pickAnimal() {
  const list = animals.value;
  if (!list.includes(animal.value)) animal.value = list[0] ?? '';
}

/** The owner left the forecast off this key: said plainly, with what it does have in the menu; the server isn't asked. */
const noForecast = computed(() => withoutForecast(pairing.value));
watch(noForecast, () => void load());

async function load() {
  if (!pairing.value) return;
  if (noForecast.value) {
    result.value = null;
    err.value = cause.value = null;
    keyRefused.value = false;
    return;
  }
  loading.value = true;
  err.value = null;
  now.value = new Date();
  try {
    result.value = await loadForecast(selection.value);
    cause.value = result.value.cause ?? null;
    keyRefused.value = false;
  } catch (e) {
    // a property that was deleted, or that this key may no longer see: back to everything
    if (e instanceof HttpError && (e.status === 403 || e.status === 404) && selection.value) {
      clearPick();
      loading.value = false;
      return load();
    }
    cause.value = e;
    err.value = explainError(e);
    // a refused key (401/403), or a server reset to first-run setup: old data shouldn't show as if fine (its saved
    // copies are deleted too, in loadForecast)
    keyRefused.value = isRefused(e);
    if (keyRefused.value) result.value = null;
  } finally {
    loading.value = false;
    pickAnimal();
  }
}

/** Things that can fail quietly: the server is the source of truth for the role, and admins see its status. */
async function sideLoads() {
  try {
    await refreshRole();
  } catch {
    // offline, or refused (the forecast load says so)
  }
  try {
    properties.value = await getProperties();
    // a camera this key can no longer see (or that was removed): back to the whole property
    if (cameraId.value && !camerasIn(properties.value, propertyId.value).some((c) => c.camera === cameraId.value)) await chooseCamera(undefined);
  } catch {
    // keep what we had
  }
  if (admin.value) {
    hiddenUpdate.value = await dismissedUpdate();
    try {
      status.value = await getStatus();
    } catch {
      status.value = null;
    }
  } else status.value = null;
}

/**
 * Offer "Re-check connection" only where it helps: an older pairing that needs the http question answered, or an
 * https server that can't be reached. Never for a server you agreed to use over http (offline is just offline),
 * and never while blocked (https broken, http answering): there's nothing to agree to, only https coming back.
 */
const recheckable = computed(
  () => !forecastServer.blocked && (cause.value instanceof InsecureRefused || (!usesHttp(pairing.value) && cause.value != null && isConnectionFailure(cause.value))),
);

// showing a saved copy (or nothing, after a failure): try again when there's signal or the server is back
useRetryWhenBack(
  () => !!pairing.value && !keyRefused.value && !forecastServer.blocked && (!!result.value?.stale || (!!err.value && !result.value)),
  () => Promise.all([load(), sideLoads()]),
);

async function recheck() {
  rechecking.value = true;
  try {
    await recheckConnection({ confirmInsecure });
    await Promise.all([load(), sideLoads()]);
  } catch (e) {
    if (e instanceof DowngradeBlocked) return; // the alert comes from the watcher
    if (!(e instanceof PairingCanceled)) await showAlert('Re-check failed', explainError(e));
  } finally {
    rechecking.value = false;
  }
}

// An https server that now only answers over http: say so clearly, once each time it happens, and keep checking
// (https, no key) so the block clears on its own when https is back.
let blockTimer: ReturnType<typeof setInterval> | null = null;
const stopBlockTimer = () => {
  if (blockTimer) clearInterval(blockTimer);
  blockTimer = null;
};
watch(
  () => forecastServer.blocked,
  (msg, before) => {
    stopBlockTimer();
    if (!msg) return;
    if (!before) void showAlert('Something is wrong with the connection', msg);
    blockTimer = setInterval(() => void load(), 60_000);
  },
);
onIonViewDidLeave(() => {
  pageShown.value = false;
  menuOpen.value = false;
  stopBlockTimer();
  leftWith = selKey();
});
onUnmounted(stopBlockTimer);

/** Which server and key the shown data came from: another pairing starts from a clean slate. */
let shownFor = '';
/** The ?camera= (and ?property=) last applied, so coming back to the tab doesn't pick it again. */
let askedFor = '';
/** The selection shown when the screen was left, so a change made on the Season log is picked up on return. */
let leftWith = '';
const selKey = () => JSON.stringify(selection.value ?? null);
// tests and older entry points may mount the screen outside the router
const route = (() => {
  try {
    return useRoute();
  } catch {
    return undefined;
  }
})();

onIonViewWillEnter(async () => {
  pageShown.value = true;
  await loadDayOrder();
  if (!forecastServer.loaded) await loadPairing();
  const who = pairing.value ? `${pairing.value.url} ${pairing.value.token}` : '';
  if (who !== shownFor) {
    shownFor = who;
    result.value = null;
    properties.value = null;
    clearPick();
    status.value = null;
    err.value = null;
    visitOpen.value = false; // it lists the other server's cameras
  }
  // opened for one camera (a linked spot's "Open in Forecast"): that camera, once per link opened
  const q = route?.query ?? {};
  const asked = typeof q.camera === 'string' && q.camera ? `${q.property ?? ''}|${q.camera}` : '';
  if (asked && asked !== askedFor) {
    const pid = Number(q.property);
    propertyId.value = q.property !== undefined && Number.isInteger(pid) ? pid : undefined;
    cameraId.value = q.camera as string;
    mix.value = undefined;
    result.value = null;
  }
  askedFor = asked;
  // the Season log's Cameras picker may have changed the choice meanwhile: show that selection's saved copy, then load it
  if (leftWith && selKey() !== leftWith) result.value = null;
  if (!pairing.value) return;
  // quietly, at most once per launch, never waited for
  void upgradeToHttpsInBackground();
  // the saved copy first, so something shows at once (and offline), with the property and camera pickers
  if (!properties.value) properties.value = await cachedProperties();
  if (!result.value) {
    result.value = await cachedForecast(selection.value);
    pickAnimal();
  }
  await Promise.all([load(), sideLoads()]);
});

async function refresh(ev: CustomEvent) {
  await Promise.all([load(), sideLoads()]);
  (ev.target as any)?.complete?.();
}

const multiProps = computed(() => !!properties.value && properties.value.length > 1);
/** The Cameras picker changed: show that choice's saved copy at once, then load it. */
async function pickCameras(v: string) {
  if (v === 'mix') return void (mixing.value = true);
  mixing.value = false;
  if (v === camValue.value) return;
  await pickMix(parseCameraPick(v, (c) => allCameras.value.find((x) => x.camera === c)?.property_id));
}
/** The checklist of cameras ("Pick cameras…") is open under the picker. */
const mixing = ref(false);
async function pickMix(next: Partial<typeof forecastPick>) {
  mixing.value = false;
  Object.assign(forecastPick, next);
  result.value = await cachedForecast(selection.value);
  pickAnimal();
  await load();
}

async function chooseCamera(id: string | undefined) {
  if (cameraId.value === id) return;
  cameraId.value = id;
  result.value = await cachedForecast(selection.value);
  pickAnimal();
  await load();
}

function openSeason(day?: string) {
  const q = new URLSearchParams();
  if (day) q.set('day', day);
  if (propertyId.value !== undefined) q.set('property', String(propertyId.value));
  if (cameraId.value) q.set('camera', cameraId.value);
  const s = q.toString();
  push(`/forecast/season${s ? `?${s}` : ''}`);
}

/** The charts, for the animal and place picked here. */
function openActivity() {
  const q = new URLSearchParams();
  if (animal.value) q.set('animal', animal.value);
  if (propertyId.value !== undefined) q.set('property', String(propertyId.value));
  if (cameraId.value) q.set('camera', cameraId.value);
  const s = q.toString();
  push(`/forecast/activity${s ? `?${s}` : ''}`);
}

/**
 * What isn't the forecast itself: Season log, I was at a camera, Upload photos and Server, each only for a key that may
 * use it. Labeled buttons in the title bar where they all fit (`wide`), else the rows of the menu (☰) at the top right.
 */
interface Option { id: string; label: string; /** its word in the title bar, when the full label is long: seven full ones don't fit a laptop */ short?: string; icon: string; sub?: string; go: () => unknown }
const options = computed<Option[]>(() => {
  const out: Option[] = [];
  if (showActivity.value && !keyRefused.value)
    out.push({
      id: 'season-row', label: 'Season log', icon: 'calendar-month-outline', go: () => openSeason(),
      sub: canSeePhotos(pairing.value) ? 'The last 14 days, or any days you pick, with their photos' : 'The last 14 days, or any days you pick, text only (no photos)',
    });
  if (canSeeGallery(pairing.value) && !keyRefused.value)
    out.push({ id: 'gallery', label: 'Gallery', icon: 'image-multiple-outline', sub: canSavePhotos(pairing.value) ? 'Every photo by date, to look at, save or share' : 'Every photo by date', go: () => push('/forecast/gallery') });
  // not while blocked (https broken, http answering): nothing can be sent then
  if (admin.value && !keyRefused.value && !forecastServer.blocked)
    out.push({ id: 'log-visit', label: 'I was at a camera', icon: 'calendar-check-outline', sub: 'A card pull, a refill, a check: people change the odds', go: () => openVisit() });
  if (admin.value && !keyRefused.value && events.value)
    out.push({ id: 'check-row', label: 'Cameras and accuracy', short: 'Cameras', icon: 'chart-box-outline', sub: 'When each camera ran, and how good the forecast is', go: () => push('/forecast/check') });
  if (admin.value && !keyRefused.value && chartsSupported(fc.value))
    out.push({ id: 'activity-row', label: 'Activity charts', short: 'Charts', icon: 'chart-bar', sub: 'By hour, day and week, and each camera', go: openActivity });
  // only for a key that may upload (the admin access key); Back comes back here
  if (admin.value && !keyRefused.value) out.push({ id: 'upload-shortcut', label: 'Upload photos', icon: 'upload', go: () => push('/forecast/upload') });
  out.push({ id: 'server-button', label: 'Server', icon: 'server-network', go: () => push('/forecast/pair') });
  return out;
});
/**
 * The title bar has room for every option and the title on one line. Measured, not guessed from the window: the server
 * shell's side menu takes room, and large text needs more. The words are measured on a hidden copy (measureEl), so the
 * answer never depends on which of the two is showing. Never on a phone held upright, however few the options.
 */
const fit = ref<'all' | 'some' | 'none'>('none');
/** Labeled buttons are showing: all of them, or all but the ones with a `short` word, which stay in the menu (☰). */
const wide = computed(() => fit.value !== 'none');
const barOptions = computed(() => (fit.value === 'all' ? options.value : fit.value === 'some' ? options.value.filter((o) => !o.short) : []));
const menuOptions = computed(() => options.value.filter((o) => !barOptions.value.includes(o)));
const MIN_BAR = 700;
const barEl = ref<HTMLElement | null>(null);
const measureEl = ref<HTMLElement | null>(null);
function fitBar() {
  const bar = barEl.value?.closest('ion-toolbar');
  const title = bar?.querySelector('ion-title');
  if (!bar || !title || !barEl.value || !measureEl.value) return;
  const whole = bar.getBoundingClientRect().width;
  if (!whole) return; // another screen is showing
  const pad = getComputedStyle(title);
  const words = title.querySelector('.page-title')?.getBoundingClientRect().width ?? 0;
  const need = words + (parseFloat(pad.paddingLeft) || 0) + (parseFloat(pad.paddingRight) || 0) + 12;
  const room = barEl.value.getBoundingClientRect().right - title.getBoundingClientRect().left;
  const all = measureEl.value.getBoundingClientRect().width;
  const later = [...measureEl.value.children].filter((x) => (x as HTMLElement).dataset.later).reduce((n, x) => n + x.getBoundingClientRect().width, 0);
  // the menu's own button takes 48 when some stay in it
  fit.value = whole < MIN_BAR ? 'none' : room >= need + all ? 'all' : later && room >= need + all - later + 48 ? 'some' : 'none';
}
let fits: ResizeObserver | null = null;
onMounted(() => {
  const bar = barEl.value?.closest('ion-toolbar');
  if (typeof ResizeObserver !== 'function' || !bar || !measureEl.value) return;
  fits = new ResizeObserver(fitBar);
  fits.observe(bar);
  fits.observe(measureEl.value);
});
onBeforeUnmount(() => fits?.disconnect());
watch(fit, async () => {
  const had = menuOpen.value || !!barEl.value?.contains(document.activeElement);
  closeMenu();
  await nextTick();
  if (had) barEl.value?.querySelector('button')?.focus({ preventScroll: true });
});
/**
 * The menu's panel. It closes on a choice, a tap outside, ☰ again, Escape, Android Back, and on leaving the screen.
 */
const menuOpen = ref(false);
const menuBtn = ref<HTMLElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);
// the focus goes to the first row, and back to ☰ on closing
useDialogFocus(menuEl, { active: menuOpen, onEscape: closeMenu });
function closeMenu() {
  menuOpen.value = false;
}
function toggleMenu() {
  menuBtn.value?.focus?.({ preventScroll: true }); // Safari doesn't on a tap: the focus comes back here
  menuOpen.value = !menuOpen.value;
}
/** Tab past the last row (or an alert that opens meanwhile) closes it: the focus never sits behind the backdrop. */
function menuBlur(e: FocusEvent) {
  const to = e.relatedTarget as Node | null;
  if (to && !menuEl.value?.contains(to) && !menuBtn.value?.contains(to)) menuOpen.value = false;
}
let menuBack: { unregister: () => void } | null = null;
watch(menuOpen, (open) => {
  menuBack?.unregister();
  menuBack = null;
  if (!open) return;
  // before the opened day's (150): the menu is on top of it
  const b = useBackButton(160, closeMenu) as unknown;
  menuBack = b && typeof (b as { unregister?: unknown }).unregister === 'function' ? (b as { unregister: () => void }) : null;
});
onUnmounted(() => menuBack?.unregister());
function choose(go: () => unknown) {
  closeMenu();
  void go();
}

/** "I was at a camera" (A11): the form open at the top of the page (in the page, no pop-up over it). */
const visitOpen = ref(false);
/** What the form opens with picked under "What did you do?" ('' from the menu; removed from the hint's Log it). */
const visitStart = ref<VisitKind>('');
const visitEl = ref<HTMLElement | null>(null);
const visitForm = ref<InstanceType<typeof VisitForm> | null>(null);
/** The form, brought into view. Open already: it keeps what was entered (only `kind` is picked, when given). */
async function openVisit(kind: VisitKind = '') {
  if (forecastServer.blocked) return;
  if (visitOpen.value) {
    if (kind) visitForm.value?.pickKind(kind);
  } else {
    visitStart.value = kind;
    visitOpen.value = true;
  }
  await nextTick();
  visitEl.value?.focus?.({ preventScroll: true });
  visitEl.value?.scrollIntoView?.({ block: 'start', behavior: calmMotion() ? 'auto' : 'smooth' });
}
/** Log it, under the server's hint: the visit form, with Took the camera down picked. */
const logTakenDown = () => openVisit(takenDown.value ? 'removed' : '');
function cancelVisit() {
  visitOpen.value = false;
  (barEl.value?.querySelector<HTMLElement>('[data-test="log-visit"]') ?? menuBtn.value)?.focus?.({ preventScroll: true });
}
async function saveVisit(v: { ts: Date; note: string; propertyId?: number; camera?: string; kind: VisitKind }) {
  logging.value = true;
  try {
    await logVisit(localIso(v.ts), v.note, v.propertyId, { camera: v.camera, kind: v.kind });
    visitOpen.value = false;
    const where = v.camera ? allCameras.value.find((c) => c.camera === v.camera)?.name : properties.value?.find((p) => p.property_id === v.propertyId)?.name;
    await toast(savedWords(v.kind, where));
  } catch (e) {
    await showAlert("Couldn't save the visit", explainError(e));
  } finally {
    logging.value = false;
  }
}

/** The version hidden with the update notice's ✕ on the Server screen (saved on the phone). */
const hiddenUpdate = ref<string | null>(null);
/**
 * What the owner should fix on the server (admin only), each said in words at the top of the page and fixed with a tap on
 * it: never a bare dot. A missing location has its own banner once there's a forecast to show it on.
 */
interface Need { id: string; icon: string; label: string; sub: string; go: () => unknown; hide?: () => unknown }
const needs = computed<Need[]>(() => {
  if (!admin.value || !status.value || keyRefused.value) return [];
  const out: Need[] = [];
  if (status.value.location_set === false && !locationNote.value && !loading.value)
    out.push({ id: 'location', icon: 'alert-outline', label: 'Your cameras need a location', sub: 'Tap to set it', go: () => fixInSettings('location') });
  const waiting = waitingNote.value?.split(' ')[0]; // the count, already checked and written out ("1,200")
  if (waiting) out.push({ id: 'waiting', icon: 'alert-outline', label: waiting === '1' ? '1 photo needs a camera' : `${waiting} photos need a camera`, sub: 'Tap to pick it', go: () => fixInSettings('') });
  const u = updateInfo(status.value);
  if (visibleUpdateLine(u, hiddenUpdate.value))
    out.push({
      id: 'update', icon: 'update', label: `Update your server to ${u.latest}`, sub: 'Tap for the steps',
      go: () => pairing.value && openExternal(howToUpdateUrl(pairing.value.url)),
      hide: () => {
        hiddenUpdate.value = u.latest;
        return dismissUpdate(u.latest!);
      },
    });
  return out;
});

/** "about 1.9 visits", "1 visit": the server sends the raw average (1.8846…). */
const HEAT: Record<Heat, string> = { cold: '#5b8fd1', usual: '#9e9e95', warm: '#f39c34', hot: '#d84315' };
const cellColor = (h: { p: number | null; ratio?: number; heat?: Heat }, best: number) =>
  h.heat ? HEAT[h.heat] : `rgba(47, 93, 58, ${best ? Math.max(0.15, (h.p ?? h.ratio ?? 0) / best) : 0.15})`;
/** The server's color band (q, 1-5, the web app's cut points) in the grid's four colors, for the hour blocks. */
const Q_HEAT: Record<number, Heat> = { 1: 'cold', 2: 'cold', 3: 'usual', 4: 'warm', 5: 'hot' };
/** An hour block's color (the server's q, else its heat, else the grid's shade) and the ink that reads on it. */
const blockColors = (best: number) => (h: DayRow['hours'][number]) => {
  const heat = (typeof h.q === 'number' ? Q_HEAT[h.q] : undefined) ?? h.heat;
  const bg = heat ? HEAT[heat] : cellColor(h, best);
  const strong = best > 0 && (h.p ?? h.ratio ?? 0) / best > 0.55;
  return { bg, fg: heat ? (heat === 'hot' ? '#fff' : '#111') : strong ? '#fff' : 'var(--ch-ink)' };
};
</script>

<template>
  <AppPage title="Forecast">
    <template #actions>
      <!-- where they fit, a labeled button for each option; else one button, so the title keeps its room. -->
      <div ref="barEl" class="bar">
        <template v-if="wide">
          <button
            v-for="o in barOptions"
            :key="o.id"
            type="button"
            class="bar-btn"
            :aria-label="o.short && o.label"
            :title="o.short && o.label"
            :data-test="o.id"
            @click="choose(o.go)"
          >
            <MdiIcon :name="o.icon" :size="20" />{{ o.short ?? o.label }}
          </button>
        </template>
        <button
          v-if="fit !== 'all'"
          ref="menuBtn"
          type="button"
          class="menu-btn"
          aria-label="Menu"
          aria-haspopup="dialog"
          :aria-expanded="menuOpen"
          data-test="menu-button"
          @click="toggleMenu"
        >
          <MdiIcon name="menu" :size="26" />
        </button>
        <!-- the buttons' width, for fitBar: never seen, read out or tapped (the words come from the style) -->
        <div class="measure-box" aria-hidden="true">
          <div ref="measureEl" class="measure" data-test="bar-measure">
            <span v-for="o in options" :key="o.id" class="bar-btn" :data-word="o.short ?? o.label" :data-later="o.short"><MdiIcon :name="o.icon" :size="20" /></span>
          </div>
        </div>
      </div>
    </template>
    <template #overlay>
      <div v-if="menuOpen" slot="fixed" class="menu-layer" data-test="menu-backdrop" @click.self="closeMenu">
        <div ref="menuEl" class="page-menu" role="dialog" aria-label="Menu" data-test="menu" @focusout="menuBlur">
          <UiRow v-for="o in menuOptions" :key="o.id" :icon="o.icon" :label="o.label" :sub="o.sub" type="button" :data-test="o.id" @click="choose(o.go)" />
        </div>
      </div>
    </template>
    <ion-refresher v-if="pairing" slot="fixed" @ion-refresh="refresh">
      <ion-refresher-content />
    </ion-refresher>

    <div v-if="forecastServer.notice && !pairing" class="banner warn">{{ forecastServer.notice }}</div>
    <!-- not connected: the same one question as the Server screen; each choice opens its one short step there. The
         words match the forecast server's own steps ("tap Forecast, then Scan the code"). -->
    <div v-if="forecastServer.loaded && !pairing" class="unpaired" data-test="unpaired">
      <p class="unpaired-lead">See the best times to sit, by animal, from your own trail cameras.</p>
      <ForecastConnectChoices @pick="(w) => push(`/forecast/pair?way=${w}`)" />
    </div>

    <template v-else-if="pairing">
      <button v-if="admin && imports.active" class="banner import" data-test="import-banner" @click="push('/forecast/storage')">
        <span><MdiIcon name="sd" :size="18" /> {{ importLabel }}</span>
        <MdiIcon name="chevron-right" :size="18" />
      </button>
      <!-- what to fix on the server, in words: the row itself goes to the fix -->
      <div v-for="n in needs" :key="n.id" class="need" :data-test="`need-${n.id}`">
        <UiRow class="need-row" :icon="n.icon" icon-color="var(--ch-brand-ink)" :label="n.label" :sub="n.sub" type="button" :data-test="`need-${n.id}-go`" @click="n.go()" />
        <button v-if="n.hide" type="button" class="need-x" aria-label="Hide until the next version" :data-test="`need-${n.id}-hide`" @click="n.hide()">
          <MdiIcon name="close" :size="20" color="var(--ch-sub)" />
        </button>
      </div>
      <div v-if="forecastServer.blocked" class="banner bad">
        {{ forecastServer.blocked }}
        <span v-if="result?.stale" class="sub">Showing the forecast saved at {{ savedAtLabel(result.fetched) }}.</span>
      </div>
      <!-- not while the saved copy is only standing in for the fresh one being loaded -->
      <SavedCopyBanner v-else-if="result?.stale && (result.cause !== undefined || !loading)" :fetched="result.fetched" what="server" :server-trouble="serverTrouble">
        <!-- one message: the banner already says offline; the server's own error only when it answered with one -->
        <span v-if="result.error && serverTrouble" class="sub">{{ result.error }}</span>
        <UiButton v-if="recheckable" title="Re-check connection" kind="secondary" icon="refresh" :loading="rechecking" @click="recheck" />
      </SavedCopyBanner>
      <div v-else-if="err" class="banner bad" data-test="forecast-error">
        {{ errText }}
        <UiButton v-if="keyRefused" title="Pair again" kind="secondary" icon="qrcode-scan" @click="push('/forecast/pair')" />
        <UiButton v-else-if="recheckable" title="Re-check connection" kind="secondary" icon="refresh" :loading="rechecking" @click="recheck" />
      </div>

      <UiEmpty v-if="noForecast" icon="paw" title="No forecast with this key" body="The owner didn’t share the forecast with this key. What they did share is in the menu." data-test="no-forecast">
        <UiButton v-if="showActivity" title="Season log" icon="calendar-month-outline" @click="openSeason()" />
      </UiEmpty>

      <!-- I was at a camera, from the menu (or the hint's Log it): it works even while the forecast can't load -->
      <div v-if="admin && !keyRefused && visitOpen" ref="visitEl" class="visit-box" tabindex="-1" data-test="visit-section">
        <UiSection title="I was at a camera">
          <VisitForm
            ref="visitForm"
            :taken-down="takenDown"
            :events="events"
            :listed="eventKinds(fc)"
            :start-kind="visitStart"
            :properties="properties ?? []"
            :cameras="allCameras"
            :picked="camValue"
            :saving="logging"
            @save="saveVisit"
            @cancel="cancelVisit"
          />
        </UiSection>
      </div>

      <!-- outside the forecast block: offline, a selection with no saved copy can still switch back. The page's one
           "Cameras:" picker (every property and camera in one drop-down, as on the web app; the Season log shows the
           same choice), then the animal: the best sits come first on screen -->
      <div v-if="!keyRefused && !noForecast && (camPickShown || (fc && animals.length > 1))" class="pad filters" data-test="filters">
        <label v-if="camPickShown" class="filter cams" data-test="cams">
          <span class="cam-word">Cameras:</span>
          <select :value="mixing ? 'mix' : camValue" aria-label="Cameras (the whole forecast follows this)" data-test="pick-cameras" @change="pickCameras(($event.target as HTMLSelectElement).value)">
            <option value="all">{{ camAll }}</option>
            <template v-for="g in camGroups" :key="g.label ?? '-'">
              <optgroup v-if="g.label" :label="g.label">
                <option v-for="o in g.opts" :key="o.value" :value="o.value" :title="o.title">{{ o.label }}</option>
              </optgroup>
              <template v-else>
                <option v-for="o in g.opts" :key="o.value" :value="o.value" :title="o.title">{{ o.label }}</option>
              </template>
            </template>
            <option v-if="allCameras.length > 2" value="mix">{{ mix ? mixLabel(allCameras, mix) : 'Pick cameras…' }}</option>
          </select>
        </label>
        <CameraMix v-if="mixing" class="mixbox" :cameras="allCameras" :properties="properties ?? []" :selection="selection" @pick="pickMix" @cancel="mixing = false" />
        <button v-else-if="mix" type="button" class="mixchange" data-test="mix-change" @click="mixing = true">Change these cameras</button>
        <label v-if="fc && animals.length > 1" class="filter">
          <span class="filter-cap">Animal</span>
          <select v-model="animal" aria-label="Animal" data-test="pick-animal">
            <option v-for="k in animals" :key="k" :value="k">{{ fc.animals[k].name }}</option>
          </select>
        </label>
      </div>

      <div v-if="loading && !fc" class="loading"><span class="spinner" /> Loading forecast…</div>

      <template v-if="fc">
        <!-- no location: the real reason there are no percentages, named first, with the way to fix it (the owner) -->
        <div v-if="locationNote" class="banner bad loc-banner" data-test="no-location">
          <span data-test="no-location-words">{{ locationNote }}</span>
          <UiButton v-if="admin" title="Set the location" kind="secondary" icon="map-marker" :loading="openingLoc" data-test="set-location" @click="setLocation" />
        </div>
        <div v-if="statusNote" class="banner">{{ statusNote }}</div>
        <!-- a camera moved or put up, or a feeder started, in the last 2 weeks: the counts may not fit yet -->
        <div v-if="recalibrating" class="banner" data-test="recalibrating">{{ recalibrating.text }}<span v-if="recalibrating.progress" class="sub">{{ recalibrating.progress }}</span></div>
        <div v-if="changedNote" class="banner" data-test="setup-changed">{{ changedNote }}</div>

      </template>

      <!-- side by side on the server's wide pages: the deer times on the left, the days ahead on the right -->
      <UiCols>
        <template v-if="fc && animals.length">
          <!-- newer servers: what the cameras saw, as plain counts; older ones: the best-sit cards -->
          <template v-if="facts">
            <UiSection :title="movingTitle(current?.name)">
              <MovingTimes :rows="parts" :note="sentence(current?.odds_note)" :reason="noCounts(current)" :show-property="multiProperty" :midday="middayLine(current?.odds, current?.name)" />
              <!-- a camera whose newest photos aren't in: which one and since when, in the server's words (the owner only) -->
              <p v-if="admin && fc.behind_note" class="pad muted small behind-note" data-test="behind-note">{{ fc.behind_note }}</p>
            </UiSection>
            <UiSection v-if="dayChance" :title="`Chance for a day${current?.name ? ` · ${current.name}` : ''}`">
              <DayChance :data="dayChance" :show-property="multiProperty" />
            </UiSection>
            <UiSection v-if="times" :title="timesTitle(current?.name)">
              <DeerTimes :days="times" :name="current?.name" :last="lastSeen" @day="openSeason" />
            </UiSection>
            <UiSection v-if="byMoon" :title="`Moon and weather${current?.name ? ` · ${current.name}` : ''}`">
              <MoonWeather :data="byMoon" />
            </UiSection>
          </template>
          <UiSection v-else :title="`Best sits · ${current?.name ?? ''}`">
            <!-- each card is a button (as on the web app): it shows that sit in the grid below, "See this morning ›" says so -->
            <!-- a tablet: the cards side by side (two or more columns), no wide empty gap between the words and the % -->
            <div class="wins">
              <BestSitCard
                v-for="(w, i) in windows"
                :key="`${w.start}-${w.property_id ?? ''}`"
                :rank="i + 1"
                :day="fmtWindow(w).day"
                :time="sitTime(w)"
                :where="w.property && (multiProperty || propertyId === undefined && properties && properties.length > 1) ? w.property : null"
                :odds="sitSays(w).odds"
                :weather="sitSays(w).weather"
                :see="sitSee(w)"
                :pct="shownPct(w)"
                :pct-low="w.pct_low ?? null"
                :pct-high="w.pct_high ?? null"
                :reason="sitReason(w)"
                :record-hits="w.record_hits ?? null"
                :record-sits="w.record_sits ?? null"
                :record-caption="recordCaption"
                :record-period="recordPeriod(w)"
                :season-hits="w.season_hits ?? null"
                :season-sits="w.season_sits ?? null"
                :headline="w.headline ?? null"
                chevron
                @select="goSit(w)"
              />
            </div>
            <div v-if="!windows.length && result?.stale" class="pad muted">No good windows left in this saved forecast. It updates when you have signal or your server is back.</div>
            <div v-else-if="!windows.length && locationMissing(fc)" class="pad muted" data-test="no-sits-location">No sits until the location is set (see above).</div>
            <div v-else-if="!windows.length" class="pad muted">No good windows in shooting light this week.</div>
            <!-- no percentage yet: the server says why ("Checking the forecast against your photos… (about 1 min)" or
                 "No % yet: …"); the sits and the grid still show, ranked by how they compare with usual -->
            <div v-if="pctNote(current)" class="pad muted small" data-test="pct-note">{{ pctNote(current) }}</div>
            <!-- only with a % on screen: what it means, in one line (the longer explanation is in the how-to) -->
            <div v-if="pctShown || (windows.length && accuracyNote(current))" class="pad muted small" data-test="sits-explained">
              <template v-if="pctShown">The % is the chance of at least one visit in the 2 hours: a rough guide, not a promise.</template>
              <!-- how often it was right: the server's own check against the photos (none until there's enough data) -->
              <template v-if="accuracyNote(current)">{{ ' ' }}<span data-test="accuracy-note">{{ accuracyNote(current) }}</span></template>
            </div>
            <!-- each card's past record in full, or why it has none (record_basis, record_reason), by its number -->
            <!-- newer servers: one plain note, said once, for the cards that lead with the last 4 weeks -->
            <div v-if="recentLine" class="pad muted small recent-note" data-test="recent-note">{{ recentLine }}</div>
            <div v-if="windows.some((w) => shownNote(w))" class="pad muted small rec-notes" data-test="record-notes">
              <template v-for="(w, i) in windows" :key="`r-${w.start}-${w.property_id ?? ''}`">
                <span v-if="shownNote(w)" class="rec-note">{{ i + 1 }}. {{ shownNote(w) }}</span>
              </template>
            </div>
            <!-- which day the forecast is checked through, when a camera's newer photos aren't in yet: the server's words -->
            <div v-if="fitLine" class="pad muted small fit-note" data-test="fit-note">{{ fitLine }}</div>
            <!-- for the owner, what to do when that card will never come: the server's words, and the way to the visit form -->
            <div v-if="fitHintLine" class="pad muted small fit-hint" data-test="fit-hint">
              <span data-test="fit-hint-words">{{ fitHintLine }}</span>
              <UiButton title="Log it" kind="secondary" icon="calendar-check-outline" data-test="fit-hint-log" @click="logTakenDown" />
            </div>
          </UiSection>
        </template>

        <template #more>
          <template v-if="fc && animals.length">
            <UiSection v-if="facts ? week.length : grid.length" :title="facts ? 'Next 7 days' : `Next ${grid.length} days`">
              <!-- one property at a time: on "All properties" a tab for each (only the grid follows them); on one property
                   or camera a plain heading naming it, as on the web app. The Cameras picker at the top rules the rest -->
              <div v-if="gridTabs" class="pad grid-tabs" role="group" aria-label="Property the grid shows" data-test="grid-tabs">
                <button
                  v-for="b in fc.properties!"
                  :key="b.property_id"
                  type="button"
                  class="grid-tab"
                  :aria-pressed="b.property_id === gridPropertyId"
                  @click="pickGridTab(b.property_id)"
                >
                  {{ b.name }}
                </button>
              </div>
              <h3 v-else-if="gridHeading" class="pad grid-title" data-test="grid-heading">
                {{ gridHeading }}<span class="grid-how"> · to see another place, change Cameras at the top</span>
              </h3>
              <div v-if="!facts" v-show="!openDay" class="pad muted small grid-head" data-test="grid-which">
                <span><b>Tap a day</b> to see its hours.</span>
              </div>
              <!-- a day opened from its row: its hours as big blocks, in the grid's place (no overlay); ✕ Close or
                   Android Back goes back to the 7 days -->
              <div v-if="openDay" ref="dayEl">
                <WeekDayHours
                  :day="openDay"
                  :title="dayTitle(openDay.date)"
                  :prev-label="neighbor(-1)"
                  :next-label="neighbor(1)"
                  :picked="openPicked"
                  :go="gridGo"
                  :says="openSays"
                  :colors="blockColors(openDay.best)"
                  :live="hourLive"
                  :usual="current?.usual"
                  :show-pct="current?.show_pct !== false"
                  @close="closeDay"
                  @prev="stepDay(-1)"
                  @next="stepDay(1)"
                  @pick="pickHour"
                />
              </div>
              <!-- the 7 days at a glance: each day's row is one big target (its squares are too small to tap one by one) -->
              <DayFacts
                v-if="factDay && factDetails"
                :day="factDay"
                :prev-label="factDetails.prev?.day"
                :next-label="factDetails.next?.day"
                :moon="factDetails.moon"
                :weather="factDetails.weather"
                :hours="factDetails.hours"
                :name="current?.name"
                @close="closeDay"
                @prev="factDetails.prev && openDayAt(factDetails.prev.date)"
                @next="factDetails.next && openDayAt(factDetails.next.date)"
              />
              <div v-if="facts" v-show="!factDay" ref="gridEl">
                <WeekAhead :rows="week" :order="dayOrder" @update:order="setDayOrder" @select="openDayAt" />
              </div>
              <div v-else v-show="!openDay" ref="gridEl" class="grid" data-test="week-grid">
                <button
                  v-for="d in grid"
                  :key="d.date"
                  type="button"
                  class="grid-row day-btn"
                  :data-date="d.date"
                  :aria-label="`${dayTitle(d.date)}: see its hours`"
                  data-test="grid-day"
                  @click="openDayAt(d.date)"
                >
                  <span class="grid-day">{{ d.label }}</span>
                  <span class="cells" aria-hidden="true">
                    <span
                      v-for="h in d.hours"
                      :key="h.hour"
                      class="cell"
                      :class="{ past: h.past, go: gridGo.includes(hourKey(h.ts)) }"
                      :data-ts="hourKey(h.ts) || undefined"
                      :style="{ background: cellColor(h, d.best), gridColumn: h.hour + 1 }"
                    />
                  </span>
                  <span class="chev" aria-hidden="true">›</span>
                </button>
                <div class="grid-row axis">
                  <span class="grid-day" />
                  <div class="cells">
                    <span v-for="h in [0, 6, 12, 18]" :key="h" class="tick" :style="{ gridColumn: `${h + 1} / span 6` }">{{ h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p` }}</span>
                  </div>
                  <span class="chev" />
                </div>
                <div class="legend muted small">
                  <span><i :style="{ background: HEAT.cold }" /> quiet</span>
                  <span><i :style="{ background: HEAT.usual }" /> usual</span>
                  <span><i :style="{ background: HEAT.warm }" /> busy</span>
                  <span><i :style="{ background: HEAT.hot }" /> best</span>
                </div>
              </div>
            </UiSection>
            <UiSection v-if="hourlyShown" :title="`Hour by hour${current?.name ? ` · ${current.name}` : ''}`">
              <HourChances :data="hourlyShown" :date="hourlyDate" :where="multiProps ? gridPropertyName : null" @day="hourlyDay" />
            </UiSection>
            <p v-if="facts && throughLine(current?.odds_through)" class="muted through" data-test="facts-through">{{ throughLine(current?.odds_through) }}</p>
          </template>

          <UiSection v-if="fresh.length" title="How fresh are the photos?">
            <div v-for="f in fresh" :key="f.id" class="fresh" data-test="fresh-row"><b v-if="multiProps">{{ f.name }}</b><span v-for="l in f.lines" :key="l">{{ l }}</span></div>
            <button v-if="events" type="button" class="fresh-go" data-test="fresh-check" @click="push('/forecast/check')">Cameras and accuracy ›</button>
          </UiSection>
          <UiSection v-if="fc && notes.length" title="Notes">
            <p v-for="(n, i) in notes" :key="i" class="pad note-line">{{ n }}</p>
          </UiSection>
        </template>
      </UiCols>

      <p class="muted foot">
        <template v-if="facts">Counted by your CheapHunter Forecast server ({{ pairing.url }}) from your own camera photos, with the weather forecast. A guide, not a promise.</template>
        <template v-else>Forecast from your CheapHunter Forecast server ({{ pairing.url }}), based on your own camera history and the weather. It's a guess, not a promise.</template>
        Shooting hours are approximate: check your state's regulations.
        <template v-if="!admin"> Read-only share key.</template>
        <br /><WeatherCredit source="open-meteo" />, via your server.
      </p>
    </template>
  </AppPage>
</template>

<style scoped>
.bar,
.measure {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bar {
  position: relative;
  margin-right: 4px;
}
.measure-box {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  visibility: hidden;
}
.measure {
  width: max-content;
}
.measure .bar-btn::after {
  content: attr(data-word);
}
.bar-btn {
  position: relative;
  flex: none;
  min-height: 44px;
  padding: 0 14px;
  border: 1.5px solid var(--ch-brand-ink);
  border-radius: 22px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.bar-btn:active {
  background: var(--ch-soft-2);
}
@media (hover: hover) {
  .bar-btn:hover {
    background: var(--ch-soft);
  }
}
.bar-btn:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: 2px;
}
.menu-btn {
  position: relative;
  width: 48px;
  height: 48px;
  margin: 0 0 0 4px;
  padding: 0;
  border: 0;
  border-radius: 24px;
  background: none;
  color: var(--ch-brand-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.menu-btn:active,
.menu-btn[aria-expanded='true'] {
  background: var(--ch-soft-2);
}
.menu-btn:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
/* the narrowest phones with large text: the title gives up side space, so "Forecast" is not cut */
@media (max-width: 359px) {
  :deep(ion-title) {
    padding-inline: 8px;
  }
}
/* over the page, under the title bar: a tap on it closes the menu and never reaches the page */
.menu-layer {
  position: absolute;
  inset: 0;
  z-index: 10;
  background: rgba(0, 0, 0, 0.3);
}
.page-menu {
  position: absolute;
  top: 4px;
  right: 8px;
  width: min(320px, calc(100% - 16px));
  max-height: calc(100% - 12px);
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
}
.page-menu :deep(.row) {
  min-height: 52px;
  line-height: 1.35;
  cursor: pointer;
}
.page-menu :deep(.row:last-child) {
  border-bottom: 0;
}
.page-menu :deep(.row:focus-visible) {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.visit-box {
  max-width: 760px;
  scroll-margin-top: 12px;
  outline: none;
}
.need {
  display: flex;
  align-items: center;
  margin: 12px 16px 0;
  border-radius: 10px;
  overflow: hidden;
  background: var(--ch-soft);
}
.need .need-row {
  flex: 1;
  min-width: 0;
  border-bottom: 0;
}
.need-x {
  flex: none;
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: none;
}
@media (min-width: 600px) {
  .wins {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  }
}
.unpaired {
  max-width: 560px;
  margin: 0 auto;
  padding: 12px 2px 0;
}
.unpaired-lead {
  margin: 4px 16px 0;
  font-size: 15px;
  line-height: 1.4;
  color: var(--ch-sub);
}
.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); /* two to a row on a phone, so "All properties" fits */
  gap: 8px;
}
.filter {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
/* the page's one Cameras picker: its own row, "Cameras:" clear and bold beside the drop-down (as on the web app) */
.filter.cams {
  grid-column: 1 / -1;
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.mixbox,
.mixchange {
  grid-column: 1 / -1;
}
.mixchange {
  justify-self: start;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--ch-brand-ink);
  text-decoration: underline;
}
.cam-word {
  flex: none;
  font-size: 17px;
  font-weight: 700;
  color: var(--ch-ink);
}
.filter.cams select {
  flex: 1;
  width: 0;
  font-size: 16px;
  font-weight: 600;
}
.filter-cap {
  font-size: 12px;
  font-weight: 600;
  color: var(--ch-sub);
}
.filter select {
  min-height: 44px;
  width: 100%;
  padding: 0 8px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
}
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
.banner.import {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  width: calc(100% - 32px);
  border: 0;
  font: inherit;
  font-size: 14px;
  text-align: left;
  background: #e3efe5;
  color: var(--ch-brand-ink);
}
.banner.import > span {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.banner .sub {
  font-size: 12px;
  color: var(--ch-sub);
}
.fresh {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 14px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.fresh + .fresh,
.fresh-go {
  border-top: 1px solid var(--ch-line);
}
.fresh-go {
  width: 100%;
  min-height: 44px;
  padding: 0 14px;
  border-width: 1px 0 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.fresh-go:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.warn {
  background: #fff4d6;
  color: #5b4500;
}
.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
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
.small {
  font-size: 12px;
}
.behind-note {
  margin: 0;
  overflow-wrap: anywhere;
}
.rec-note {
  display: block;
  margin-top: 4px;
}
/* its own line under the sits and their notes */
.fit-note {
  overflow-wrap: anywhere;
}
/* the owner's hint on its own line, its button 8px under the words (never touching) */
.fit-hint {
  display: block;
  margin: 4px 0 8px;
}
/* under another note: a clear 10px between the two (their paddings alone would leave 28px) */
.pad + .recent-note,
.pad + .fit-note {
  margin-top: -18px;
}
/* the owner's hint goes with the line above it (8px under), and its button sits on its own line, 8px under the words */
.fit-hint {
  margin-top: -20px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  overflow-wrap: anywhere;
}
.grid {
  padding: 6px 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.grid-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* a day's row: one big target (48 px tall, the whole width), with a › and a pressed look */
.day-btn {
  min-height: 48px;
  width: 100%;
  padding: 0 4px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--ch-ink);
  font: inherit;
  text-align: left;
}
.day-btn:active {
  background: var(--ch-control);
}
.day-btn:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -2px;
}
.chev {
  width: 14px;
  flex-shrink: 0;
  font-size: 22px;
  line-height: 1;
  color: var(--ch-sub);
  text-align: center;
}
.axis {
  padding: 0 4px;
}
.grid-day {
  width: 52px;
  font-size: 12px;
  font-weight: 600;
  flex-shrink: 0;
}
.cells {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(24, 1fr);
  gap: 1px;
}
.cell {
  height: 26px;
  min-width: 0;
  border-radius: 2px;
}
.grid-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  font-size: 13px;
}
/* the grid's tabs on "All properties": one property at a time */
.grid-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.grid-tab {
  min-height: 40px;
  padding: 0 14px;
  border: 1.5px solid var(--ch-line);
  border-radius: 20px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.grid-tab[aria-pressed='true'] {
  border-color: var(--ch-brand-ink);
  background: var(--ch-brand);
  color: #fff;
}
/* the grid's heading on one property or camera: the place, and how to see another */
.grid-title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.grid-how {
  font-size: 13px;
  font-weight: 400;
  color: var(--ch-sub);
}
/* the best sit picked from its card: its two hours, outlined thick in ink with a white ring inside (it shows on
   every color) */
.cell.go {
  outline: 3px solid var(--ch-ink);
  outline-offset: 0;
  box-shadow: inset 0 0 0 2px #fff;
  position: relative;
  z-index: 2;
}
/* an hour that has passed (an older saved copy): grayed out */
.cell.past {
  opacity: 0.2;
  filter: grayscale(1);
}
.axis .tick {
  font-size: 10px;
  color: var(--ch-sub);
}
.legend {
  display: flex;
  gap: 12px;
  margin-top: 6px;
  flex-wrap: wrap;
}
.legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  vertical-align: middle;
}
.through {
  margin: 10px 20px 0;
  font-size: 12px;
}
.note-line {
  margin: 0;
  font-size: 13px;
  line-height: 1.38;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
