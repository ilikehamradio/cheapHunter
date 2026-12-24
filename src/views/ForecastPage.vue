<script setup lang="ts">
import { IonRefresher, IonRefresherContent, onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, nextTick, onUnmounted, ref, toRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import ForecastConnectChoices from '../components/ForecastConnectChoices.vue';
import SavedCopyBanner from '../components/SavedCopyBanner.vue';
import AppPage from '../components/ui/AppPage.vue';
import WeatherCredit from '../components/WeatherCredit.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import VisitForm from '../components/VisitForm.vue';
import { showAlert, toast } from '../composables/dialogs';
import { confirmInsecure } from '../composables/insecurePrompt';
import { useNav } from '../composables/nav';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import {
  animalHours, animalOrder, bestWindows, cachedForecast, cachedProperties, camerasIn, canSeeActivity, forecastPick, selectionFor, dayRows, explainError, fmtWindow, forecastServer, getProperties, getStatus,
  gridHourLabel, isConnectionFailure, isRefused, UNREACHABLE, loadForecast, loadPairing, localIso, logVisit, PairingCanceled, parseLocal, pct, sitPct, recheckConnection, refreshRole,
  DowngradeBlocked, sitWords, statusMessage, waitingForCameraNote, upcomingWindows, upgradeToHttpsInBackground, usesHttp, weatherByHour, type DayRow, type ForecastResult, type ForecastWindow,
  type Heat, type Selection, type ServerProperty, type ServerStatus, type VisitKind,
} from '../lib/forecastServer';
import { HttpError, InsecureRefused } from '../lib/platform/http';
import { savedAtLabel } from '../lib/savedCopy';
import { OFFLINE_MESSAGE, percent } from '../lib/serverStorage';
import { allLabel, cameraPickGroups, cameraPickValue, parseCameraPick } from '../lib/cameraPick';
import { sitLink } from '../lib/plainWords';
import { canSeePhotos } from '../lib/serverPhotos';
import { dismissedUpdate, updateInfo, visibleUpdateLine } from '../lib/serverUpdates';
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
const animal = ref<string>('');
const status = ref<ServerStatus | null>(null);
const logging = ref(false);
/** The last failure (or the reason a saved copy is shown), to offer the right action. */
const cause = ref<unknown>(null);
const rechecking = ref(false);

const selection = computed<Selection | undefined>(() => selectionFor(propertyId.value, cameraId.value));
/** Every camera this key can see, at every property: the Cameras picker shows when there's a choice to make. */
const allCameras = computed(() => camerasIn(properties.value));
/**
 * The page's one "Cameras:" picker, as on the web app: everything, each property and each camera in one drop-down
 * (the Season log shows the same choice). Two cameras with the same name also show their folder.
 */
const camGroups = computed(() => cameraPickGroups(properties.value ?? [], allCameras.value, propertyId.value));
const camAll = computed(() => allLabel(camGroups.value));
const camValue = computed(() => cameraPickValue(propertyId.value, cameraId.value));
const camPickShown = computed(() => allCameras.value.length > 1);
const showActivity = computed(() => canSeeActivity(pairing.value));
const fc = computed(() => result.value?.forecast ?? null);
const animals = computed(() => (fc.value ? animalOrder(fc.value) : []));
const multiProperty = computed(() => (fc.value?.properties?.length ?? 0) > 1);
/** The phone's clock as of the last load: hours and windows before it are grayed out or left out. */
const now = ref(new Date());
const windows = computed(() => (fc.value && animal.value ? upcomingWindows(bestWindows(fc.value, animal.value), now.value).slice(0, 5) : []));
/**
 * The week grid shows one property at a time. The Cameras picker rules it (as on the web app): on "All properties"
 * (a forecast with several properties) the grid has a tab for each; on one property or camera it has a plain
 * heading naming it.
 */
const gridTabs = computed(() => propertyId.value === undefined && !cameraId.value && (fc.value?.properties?.length ?? 0) > 1);
/** The property tab picked on "All properties" (only the grid follows it); null: the best sit's property. */
const gridTab = ref<number | null>(null);
const grid = computed(() => (fc.value && animal.value ? dayRows(animalHours(fc.value, animal.value, gridTabs.value ? gridPropertyId.value : undefined), 7, now.value) : []));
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
    const top = windows.value[0]?.property_id;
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
/** The tapped square of the grid ("date|hour"), or null: its hour and % show in a bubble (no hover on a phone). */
const gridPick = ref<string | null>(null);
const gridPickLabel = computed(() => {
  if (!gridPick.value) return null;
  const [date, hour] = gridPick.value.split('|');
  const h = grid.value.find((d) => d.date === date)?.hours.find((x) => x.hour === Number(hour));
  return h ? hourSays(date, h, multiProps.value ? gridPropertyName.value : undefined) : null;
});
/** The grid property's weather by hour, for the plain words in the bubble. */
const gridWeather = computed(() => weatherByHour(fc.value, gridPropertyId.value));
/** One square in plain words, the same as the web app's bubble: "Fri, Dec 25, 6–7 PM. Best time: 3 times better than usual, about 32%. …" */
const hourSays = (date: string, h: DayRow['hours'][number], property?: string) =>
  gridHourLabel(date, h, { property, usual: current.value?.usual, wx: h.ts ? gridWeather.value.get(h.ts.slice(0, 13)) : undefined, now: now.value });
/** A best sit's odds and weather in plain words, as on the web app's cards. */
const sitSays = (w: ForecastWindow) => sitWords(w.p, current.value?.usual, weatherByHour(fc.value, w.property_id).get(w.start.slice(0, 13)));
/** The best sit picked from its card: its two hours ("2026-12-25T07"), outlined in the grid. */
const gridGo = ref<string[]>([]);
const hourKey = (ts?: string) => (ts ? ts.slice(0, 13) : '');
const closeBubble = () => {
  gridPick.value = null;
  gridGo.value = [];
};
/** A tap on a square picks it; a tap on the picked one again closes its bubble (✕ does too). */
const tapCell = (date: string, hour: number) => {
  if (gridPick.value === `${date}|${hour}`) closeBubble();
  else gridPick.value = `${date}|${hour}`;
};
watch([animal, propertyId, cameraId], closeBubble);
const gridEl = ref<HTMLElement | null>(null);
/** The hour a sit starts, for its card's link ("See this morning ›"). */
const sitHour = (w: ForecastWindow) => parseLocal(w.start).getHours();
/**
 * A best-sit card tapped (as on the web app): the grid shows that sit's property (its tab, on "All properties"),
 * outlines its two hours, opens the bubble on the first one and brings it on screen (no smooth scroll when the
 * phone asks for reduced motion).
 */
async function goSit(w: ForecastWindow) {
  if (gridTabs.value && w.property_id !== undefined) gridTab.value = w.property_id;
  const first = hourKey(w.start);
  gridGo.value = [first, hourKey(localIso(new Date(parseLocal(w.start).getTime() + 3600e3)))];
  const at = grid.value.flatMap((d) => d.hours.map((h) => ({ d, h }))).find(({ h }) => hourKey(h.ts) === first);
  gridPick.value = at ? `${at.d.date}|${at.h.hour}` : null;
  await nextTick();
  const cell = gridEl.value?.querySelector<HTMLElement>(`[data-ts="${first}"]`) ?? gridEl.value;
  if (!cell) return;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  cell.focus?.({ preventScroll: true });
  cell.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}
const current = computed(() => (fc.value && animal.value ? fc.value.animals[animal.value] : undefined));
const statusNote = computed(() => statusMessage(fc.value?.status));
/** Photos at the top of a storage the server won't read until a camera is picked for them (admin's status only). */
const waitingNote = computed(() => waitingForCameraNote(status.value));
const notes = computed(() => fc.value?.notes ?? []);

function pickAnimal() {
  const list = animals.value;
  if (!list.includes(animal.value)) animal.value = list[0] ?? '';
}

async function load() {
  if (!pairing.value) return;
  loading.value = true;
  err.value = null;
  now.value = new Date();
  try {
    result.value = await loadForecast(selection.value);
    cause.value = result.value.cause ?? null;
    keyRefused.value = false;
  } catch (e) {
    // a property that was deleted, or that this key may no longer see: back to everything
    if (e instanceof HttpError && (e.status === 403 || e.status === 404) && (propertyId.value !== undefined || cameraId.value !== undefined)) {
      propertyId.value = undefined;
      cameraId.value = undefined;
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
  if (!forecastServer.loaded) await loadPairing();
  const who = pairing.value ? `${pairing.value.url} ${pairing.value.token}` : '';
  if (who !== shownFor) {
    shownFor = who;
    result.value = null;
    properties.value = null;
    propertyId.value = undefined;
    cameraId.value = undefined;
    status.value = null;
    err.value = null;
  }
  // opened for one camera (a linked spot's "Open in Forecast"): that camera, once per link opened
  const q = route?.query ?? {};
  const asked = typeof q.camera === 'string' && q.camera ? `${q.property ?? ''}|${q.camera}` : '';
  if (asked && asked !== askedFor) {
    const pid = Number(q.property);
    propertyId.value = q.property !== undefined && Number.isInteger(pid) ? pid : undefined;
    cameraId.value = q.camera as string;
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
  if (v === camValue.value) return;
  const next = parseCameraPick(v, (c) => allCameras.value.find((x) => x.camera === c)?.property_id);
  propertyId.value = next.propertyId;
  cameraId.value = next.cameraId;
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

function openActivity(page: 'activity' | 'season' = 'activity') {
  const q = new URLSearchParams();
  if (propertyId.value !== undefined) q.set('property', String(propertyId.value));
  if (cameraId.value) q.set('camera', cameraId.value);
  const s = q.toString();
  push(`/forecast/${page}${s ? `?${s}` : ''}`);
}

/** "I was at a camera" (A11): the form open under Activity (in the page, no pop-up over it). */
const visitOpen = ref(false);
async function saveVisit(v: { ts: Date; note: string; propertyId?: number; camera?: string; kind: VisitKind }) {
  logging.value = true;
  try {
    await logVisit(localIso(v.ts), v.note, v.propertyId, { camera: v.camera, kind: v.kind });
    visitOpen.value = false;
    const where = v.camera ? allCameras.value.find((c) => c.camera === v.camera)?.name : properties.value?.find((p) => p.property_id === v.propertyId)?.name;
    await toast(`Saved${where ? `: you were at ${where}` : ''}. The forecast updates shortly.`);
  } catch (e) {
    await showAlert("Couldn't save the visit", explainError(e));
  } finally {
    logging.value = false;
  }
}

/** The version hidden with the update notice's ✕ on the Server screen (saved on the phone). */
const hiddenUpdate = ref<string | null>(null);
/**
 * Something on the Server screen needs a look (admin only): a new version not yet hidden, photos waiting for a
 * camera, or no location set (no weather forecast). Shown as a dot on the Server button; the details are there.
 */
const serverAttention = computed(
  () => admin.value && !!status.value && (!!visibleUpdateLine(updateInfo(status.value), hiddenUpdate.value) || !!waitingNote.value || status.value.location_set === false),
);

/** "about 1.9 visits", "1 visit": the server sends the raw average (1.8846…). */
const perDay = (n: number) => {
  const r = n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
  return `${r.toLocaleString()} ${r === 1 ? 'visit' : 'visits'}`;
};
const HEAT: Record<Heat, string> = { cold: '#5b8fd1', usual: '#9e9e95', warm: '#f39c34', hot: '#d84315' };
const cellColor = (h: { p: number; heat?: Heat }, best: number) => (h.heat ? HEAT[h.heat] : `rgba(47, 93, 58, ${best ? Math.max(0.15, h.p / best) : 0.15})`);
</script>

<template>
  <AppPage title="Forecast">
    <template #actions>
      <!-- a word, not a bare gear: it opens pairing and the server's tools (not the app's settings). A dot: something
           there needs a look (a new version, photos waiting for a camera, no location set) -->
      <button
        type="button"
        class="server-btn"
        :aria-label="serverAttention ? 'Server: something needs a look' : 'Server'"
        data-test="server-button"
        @click="push('/forecast/pair')"
      >
        Server<span v-if="serverAttention" class="server-dot" data-test="server-dot" aria-hidden="true" />
      </button>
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

      <!-- outside the forecast block: offline, a selection with no saved copy can still switch back. The page's one
           "Cameras:" picker (every property and camera in one drop-down, as on the web app; the Season log shows the
           same choice), then the animal: the best sits come first on screen -->
      <div v-if="!keyRefused && (camPickShown || (fc && animals.length > 1))" class="pad filters" data-test="filters">
        <label v-if="camPickShown" class="filter cams" data-test="cams">
          <span class="cam-word">Cameras:</span>
          <select :value="camValue" aria-label="Cameras (the whole forecast follows this)" data-test="pick-cameras" @change="pickCameras(($event.target as HTMLSelectElement).value)">
            <option value="all">{{ camAll }}</option>
            <template v-for="g in camGroups" :key="g.label ?? '-'">
              <optgroup v-if="g.label" :label="g.label">
                <option v-for="o in g.opts" :key="o.value" :value="o.value" :title="o.title">{{ o.label }}</option>
              </optgroup>
              <template v-else>
                <option v-for="o in g.opts" :key="o.value" :value="o.value" :title="o.title">{{ o.label }}</option>
              </template>
            </template>
          </select>
        </label>
        <label v-if="fc && animals.length > 1" class="filter">
          <span class="filter-cap">Animal</span>
          <select v-model="animal" aria-label="Animal" data-test="pick-animal">
            <option v-for="k in animals" :key="k" :value="k">{{ fc.animals[k].name }}</option>
          </select>
        </label>
      </div>

      <div v-if="loading && !fc" class="loading"><span class="spinner" /> Loading forecast…</div>

      <template v-if="fc">
        <div v-if="statusNote" class="banner">{{ statusNote }}</div>

        <template v-if="animals.length">
          <UiSection :title="`Best sits · ${current?.name ?? ''}`">
            <!-- each card is a button (as on the web app): it shows that sit in the grid below, "See this morning ›" says so -->
            <button
              v-for="(w, i) in windows"
              :key="`${w.start}-${w.property_id ?? ''}`"
              type="button"
              class="win"
              data-test="win"
              @click="goSit(w)"
            >
              <span class="rank">{{ i + 1 }}</span>
              <span class="win-body">
                <span class="win-day">{{ fmtWindow(w).day }}</span>
                <span class="muted">{{ fmtWindow(w).time }}<template v-if="w.property && (multiProperty || propertyId === undefined && properties && properties.length > 1)"> · {{ w.property }}</template></span>
                <span v-if="sitSays(w).odds" class="win-odds" data-test="win-odds">{{ sitSays(w).odds }}</span>
                <span v-if="sitSays(w).weather" class="muted small" data-test="win-wx">{{ sitSays(w).weather }}</span>
                <span class="win-see" data-test="win-see">{{ sitLink(sitHour(w)) }}</span>
              </span>
              <span class="win-p" data-test="win-p"><b>{{ sitPct(w.p) }}</b><span class="win-p-label"> chance of a visit</span></span>
            </button>
            <div v-if="!windows.length && result?.stale" class="pad muted">No good windows left in this saved forecast. It updates when you have signal or your server is back.</div>
            <div v-else-if="!windows.length" class="pad muted">No good windows in shooting light this week.</div>
            <div v-if="current?.usual" class="pad muted small">
              Chance of at least one visit in the 2 hours. A usual hour in shooting light: {{ pct(current.usual) }}.
              <template v-if="typeof current.recent_per_day === 'number'"> Lately {{ perDay(current.recent_per_day) }} a day.</template>
            </div>
          </UiSection>

          <UiSection v-if="grid.length" :title="`Next ${grid.length} days`">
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
            <div class="pad muted small grid-head" data-test="grid-which">
              <span><b>Tap a square</b> to see that hour.</span>
            </div>
            <div v-if="gridPickLabel" class="grid-bubble" role="status" data-test="grid-bubble">
              <span>{{ gridPickLabel }}</span>
              <button type="button" class="bubble-x" aria-label="Close" data-test="grid-bubble-close" @click="closeBubble">✕</button>
            </div>
            <div ref="gridEl" class="grid">
              <div v-for="d in grid" :key="d.date" class="grid-row">
                <span class="grid-day">{{ d.label }}</span>
                <div class="cells">
                  <button
                    v-for="h in d.hours"
                    :key="h.hour"
                    type="button"
                    class="cell"
                    :class="{ past: h.past, picked: gridPick === `${d.date}|${h.hour}`, go: gridGo.includes(hourKey(h.ts)) }"
                    :data-ts="hourKey(h.ts) || undefined"
                    :style="{ background: cellColor(h, d.best), gridColumn: h.hour + 1 }"
                    :aria-label="hourSays(d.date, h)"
                    :aria-pressed="gridPick === `${d.date}|${h.hour}`"
                    @click="tapCell(d.date, h.hour)"
                  />
                </div>
              </div>
              <div class="grid-row axis">
                <span class="grid-day" />
                <div class="cells">
                  <span v-for="h in [0, 6, 12, 18]" :key="h" class="tick" :style="{ gridColumn: `${h + 1} / span 6` }">{{ h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p` }}</span>
                </div>
              </div>
              <div class="legend muted small">
                <span><i :style="{ background: HEAT.cold }" /> quiet</span>
                <span><i :style="{ background: HEAT.usual }" /> usual</span>
                <span><i :style="{ background: HEAT.warm }" /> busy</span>
                <span><i :style="{ background: HEAT.hot }" /> best</span>
              </div>
            </div>
          </UiSection>
        </template>
      </template>

      <!-- outside the forecast block: the activity pages and I was at a camera work even while the forecast can't load -->
      <UiSection v-if="!keyRefused && (showActivity || admin)" title="Activity" data-test="activity-section">
        <template v-if="showActivity">
          <UiRow icon="history" label="Recent activity" sub="Visits and sightings, text only (no photos)" @click="openActivity()" />
          <UiRow
            icon="calendar-month-outline"
            label="Season log"
            :sub="canSeePhotos(pairing) ? 'Each day’s visits, with their photos' : 'Each day’s visits, text only (no photos)'"
            data-test="season-row"
            @click="openActivity('season')"
          />
        </template>
        <UiRow
          v-if="admin"
          icon="calendar-check-outline"
          label="I was at a camera"
          sub="Pulled a card, filled a feeder, checked a camera: people at the spot change the odds"
          data-test="log-visit"
          :aria-expanded="visitOpen"
          @click="forecastServer.blocked || (visitOpen = !visitOpen)"
        >
          <template #right><MdiIcon :name="visitOpen ? 'chevron-up' : 'chevron-down'" :size="20" color="var(--ch-sub)" /></template>
        </UiRow>
        <VisitForm
          v-if="admin && visitOpen"
          :properties="properties ?? []"
          :cameras="allCameras"
          :picked="camValue"
          :saving="logging"
          @save="saveVisit"
          @cancel="visitOpen = false"
        />
      </UiSection>

      <UiSection v-if="fc && notes.length" title="Notes">
        <p v-for="(n, i) in notes" :key="i" class="pad note-line">{{ n }}</p>
      </UiSection>

      <p class="muted foot">
        Forecast from your CheapHunter Forecast server ({{ pairing.url }}), based on your own camera history and the weather. It's a guess,
        not a promise. Shooting hours are approximate: check your state's regulations.
        <template v-if="!admin"> Read-only share key.</template>
        <br /><WeatherCredit source="open-meteo" />, via your server.
      </p>
    </template>
  </AppPage>
</template>

<style scoped>
.server-btn {
  position: relative;
  min-height: 44px;
  padding: 0 14px;
  margin: 0 4px;
  border: 1.5px solid var(--ch-brand-ink);
  border-radius: 22px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  align-self: center;
}
.server-btn:active {
  background: var(--ch-soft);
}
.server-dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--ch-danger);
}
.win-odds {
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-brand-ink);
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
  border: 1px solid var(--ch-line);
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
.warn {
  background: #fff4d6;
  color: #5b4500;
}
.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger);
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
.win {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  border: 0;
  border-bottom: 1px solid var(--ch-line);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* each best-sit card is a button: a press shows, the keyboard ring shows */
.win:active {
  background: var(--ch-soft);
}
.win:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.win-body > span {
  display: block;
}
/* the card's link: what a tap does ("See this morning ›") */
.win-body > .win-see {
  display: inline-block;
  margin-top: 6px;
  padding: 5px 12px;
  border-radius: 6px;
  background: var(--ch-brand);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
.rank {
  width: 24px;
  height: 24px;
  border-radius: 12px;
  background: var(--ch-brand);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.win-body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere; /* a long name without spaces wraps, never under the chance */
}
.win-day {
  font-size: 15px;
  font-weight: 600;
}
/* the chance stands out on the right, as on the web app: just a big N%, centered top to bottom (the label is
   implied; screen readers still hear "48% chance of a visit") */
.win-p {
  flex: none;
  align-self: center;
  position: relative;
  text-align: right;
  max-width: 80px;
}
.win-p b {
  display: block;
  font-size: 28px;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--ch-brand-ink);
}
/* for screen readers only: nothing shows under the % */
.win-p-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
@media (max-width: 360px) {
  .win-p b {
    font-size: 24px;
  }
}
.small {
  font-size: 12px;
}
.grid {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.grid-row {
  display: flex;
  align-items: center;
  gap: 8px;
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
  height: 18px;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 2px;
}
/* the tapped square: outlined, its hour and % in the bubble above the grid */
.cell.picked {
  outline: 2.5px solid var(--ch-ink);
  outline-offset: 1px;
  position: relative;
  z-index: 1;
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
.grid-bubble {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 12px;
  padding: 8px 4px 8px 12px;
  border-radius: 10px;
  background: #222;
  color: #fff;
  font-size: 15px;
  font-weight: 600;
}
/* the bubble's close: a big enough target, never over the words */
.bubble-x {
  flex: none;
  margin-left: auto;
  min-width: 40px;
  min-height: 40px;
  margin-top: -6px;
  margin-bottom: -6px;
  border: 0;
  background: none;
  color: #fff;
  font-size: 18px;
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
.note-line {
  margin: 0;
  font-size: 13px;
  line-height: 18px;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
