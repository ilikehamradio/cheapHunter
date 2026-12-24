<script setup lang="ts">
import { IonRefresher, IonRefresherContent, onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, onUnmounted, ref, toRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import ForecastSetupGuideLink from '../components/ForecastSetupGuideLink.vue';
import SavedCopyBanner from '../components/SavedCopyBanner.vue';
import AppPage from '../components/ui/AppPage.vue';
import WeatherCredit from '../components/WeatherCredit.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { confirmDialog, promptDialog, showAlert, toast } from '../composables/dialogs';
import { confirmInsecure } from '../composables/insecurePrompt';
import { useNav } from '../composables/nav';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import {
  animalHours, animalOrder, bestWindows, cachedForecast, cachedProperties, camerasIn, canSeeActivity, dayOnly, forecastPick, selectionFor, dayRows, explainError, fmtWindow, forecastServer, getProperties, getStatus,
  gridHourLabel, isConnectionFailure, isRefused, UNREACHABLE, loadForecast, loadPairing, localIso, logVisit, PairingCanceled, parseLocal, pct, sitPct, recheckConnection, refreshRole,
  DowngradeBlocked, openServerSettings, statusMessage, waitingForCameraNote, upcomingWindows, upgradeToHttpsInBackground, usesHttp, type ForecastResult, type Heat, type Selection, type ServerProperty,
  type ServerStatus,
} from '../lib/forecastServer';
import { HttpError, InsecureRefused } from '../lib/platform/http';
import { openExternal } from '../lib/platform/share';
import { savedAtLabel } from '../lib/savedCopy';
import { OFFLINE_MESSAGE, percent } from '../lib/serverStorage';
import { cameraLabels } from '../lib/serverUpload';
import { canSeePhotos } from '../lib/serverPhotos';
import { dismissedUpdate, dismissUpdate, howToUpdateUrl, setUpdateCheck, UPDATE_CHECK_LABEL, UPDATE_CHECK_SUB, updateInfo, visibleUpdateLine } from '../lib/serverUpdates';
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
/** The cameras of the chosen property (or of all), as the server lets this key see them: the picker needs two. */
const cameraChoices = computed(() => camerasIn(properties.value, propertyId.value));
/** Camera names as shown: two cameras with the same name also show their folder, so they never look like one. */
const chipLabels = computed(() => cameraLabels(cameraChoices.value));
const statusLabels = computed(() => cameraLabels(status.value?.cameras ?? []));
const showActivity = computed(() => canSeeActivity(pairing.value));
const fc = computed(() => result.value?.forecast ?? null);
const animals = computed(() => (fc.value ? animalOrder(fc.value) : []));
const multiProperty = computed(() => (fc.value?.properties?.length ?? 0) > 1);
/** The phone's clock as of the last load: hours and windows before it are grayed out or left out. */
const now = ref(new Date());
const windows = computed(() => (fc.value && animal.value ? upcomingWindows(bestWindows(fc.value, animal.value), now.value).slice(0, 5) : []));
const grid = computed(() => (fc.value && animal.value ? dayRows(animalHours(fc.value, animal.value), 7, now.value) : []));
/** The saved copy is shown because the server answered with an error (rather than not at all). */
const serverTrouble = computed(() => cause.value instanceof HttpError);
/**
 * The red banner's words. No answer at all from a server that worked before is no signal or the server being off:
 * say so, and don't send people to doubt an address that's fine ("check the address" is for pairing).
 */
const errText = computed(() => (err.value === UNREACHABLE ? OFFLINE_MESSAGE : err.value));
const gridProperty = computed(() => (multiProperty.value && propertyId.value === undefined ? fc.value?.properties?.[0]?.name : undefined));
/** The property the grid shows: the one picked, else (all properties) the first one. Its picker sits in the card. */
const gridPropertyId = computed(() => propertyId.value ?? fc.value?.properties?.[0]?.property_id ?? properties.value?.[0]?.property_id);
const gridPropertyName = computed(() => properties.value?.find((p) => p.property_id === gridPropertyId.value)?.name ?? gridProperty.value);
/** The tapped square of the grid ("date|hour"), or null: its hour and % show in a bubble (no hover on a phone). */
const gridPick = ref<string | null>(null);
const gridPickLabel = computed(() => {
  if (!gridPick.value) return null;
  const [date, hour] = gridPick.value.split('|');
  const h = grid.value.find((d) => d.date === date)?.hours.find((x) => x.hour === Number(hour));
  return h ? gridHourLabel(date, h, multiProps.value ? gridPropertyName.value : undefined) : null;
});
/** A tap on a square picks it; a tap on the picked one again closes its bubble. */
const tapCell = (date: string, hour: number) => (gridPick.value = gridPick.value === `${date}|${hour}` ? null : `${date}|${hour}`);
watch([animal, propertyId, cameraId], () => (gridPick.value = null));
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
function pickProperty(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  void chooseProperty(v === '' ? undefined : Number(v));
}
function pickCamera(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  void chooseCamera(v === '' ? undefined : v);
}
async function chooseProperty(id: number | undefined) {
  if (propertyId.value === id && cameraId.value === undefined) return;
  propertyId.value = id;
  cameraId.value = undefined;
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

async function addVisit() {
  const note = await promptDialog('Log a visit now?', { placeholder: 'Note (optional), e.g. filled the feeder', okText: 'Log visit' });
  if (note === null) return;
  logging.value = true;
  try {
    await logVisit(localIso(), note.trim().slice(0, 200), propertyId.value);
    await toast('Visit logged. The forecast updates shortly.');
  } catch (e) {
    await showAlert("Couldn't log the visit", explainError(e));
  } finally {
    logging.value = false;
  }
}

const opening = ref(false);
/** The server's own web Settings inside the app, signed in with a one-time code (never the key). Admin only. */
async function openSettings() {
  opening.value = true;
  try {
    await openServerSettings();
    void sideLoads(); // back from Server settings: e.g. photos waiting for a camera have one now
  } catch (e) {
    await showAlert("Couldn't open the server's settings", explainError(e));
  } finally {
    opening.value = false;
  }
}

/** Check for new versions (the server's own setting, off by default; serverUpdates.ts): read from the status. */
const update = computed(() => updateInfo(status.value));
/** The version hidden with the notice's ✕ (saved on the phone): it stays hidden until a newer one is out. */
const hiddenUpdate = ref<string | null>(null);
void dismissedUpdate().then((v) => (hiddenUpdate.value = v));
const updateNotice = computed(() => visibleUpdateLine(update.value, hiddenUpdate.value));
async function hideUpdateNotice() {
  const v = update.value.latest;
  if (!v) return;
  hiddenUpdate.value = v;
  await dismissUpdate(v);
}
const savingUpdate = ref(false);
async function toggleUpdateCheck(on: boolean) {
  if (savingUpdate.value) return;
  savingUpdate.value = true;
  try {
    const u = await setUpdateCheck(on);
    if (status.value) status.value = { ...status.value, update_check: u.enabled, update_available: u.available, latest_version: u.latest, checked_at: u.checkedAt };
    await toast(on ? 'Check for new versions: on' : 'Check for new versions: off');
  } catch (e) {
    await showAlert("Couldn't change the setting", explainError(e));
  } finally {
    savingUpdate.value = false;
  }
}
/** The steps for updating: the server's own How-to page, in the browser (no key needed, works without internet). */
async function openUpdateHowTo() {
  if (pairing.value) await openExternal(howToUpdateUrl(pairing.value.url));
}

async function openPanel() {
  if (!pairing.value) return;
  if (await confirmDialog('Open the web control panel?', `Opens ${pairing.value.url} in your browser. Sign in there with the admin access key.`, 'Open'))
    await openExternal(`${pairing.value.url}/`);
}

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
      <button class="icon-btn" aria-label="Forecast server" @click="push('/forecast/pair')"><MdiIcon name="cog-outline" /></button>
    </template>
    <ion-refresher v-if="pairing" slot="fixed" @ion-refresh="refresh">
      <ion-refresher-content />
    </ion-refresher>

    <div v-if="forecastServer.notice && !pairing" class="banner warn">{{ forecastServer.notice }}</div>
    <UiEmpty
      v-if="forecastServer.loaded && !pairing"
      icon="paw"
      title="No forecast server paired"
      body="CheapHunter Forecast is a server you run yourself for your trail cameras. Pair it to see the best times to sit, by animal."
    >
      <UiButton title="Pair a server" icon="qrcode-scan" @click="push('/forecast/pair')" />
      <ForecastSetupGuideLink class="setup-guide-note" />
    </UiEmpty>

    <template v-else-if="pairing">
      <div v-if="usesHttp(pairing)" class="conn">Not encrypted (http)</div>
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

      <!-- outside the forecast block: offline, a selection with no saved copy can still switch back. One compact row of
           drop-downs (property, camera, animal) instead of rows of chips: the best sits come first on screen -->
      <div v-if="!keyRefused && (multiProps || cameraChoices.length > 1 || (fc && animals.length > 1))" class="pad filters" data-test="filters">
        <label v-if="multiProps" class="filter">
          <span class="filter-cap">Property</span>
          <select :value="propertyId ?? ''" aria-label="Property" data-test="pick-property" @change="pickProperty">
            <option value="">All properties</option>
            <option v-for="p in properties!" :key="p.property_id" :value="p.property_id">{{ p.name }}</option>
          </select>
        </label>
        <label v-if="cameraChoices.length > 1" class="filter">
          <span class="filter-cap">Camera</span>
          <select :value="cameraId ?? ''" aria-label="Cameras" data-test="pick-camera" @change="pickCamera">
            <option value="">All cameras</option>
            <option v-for="c in cameraChoices" :key="c.camera" :value="c.camera">{{ chipLabels.get(c.camera) ?? c.name }}</option>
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
            <div v-for="(w, i) in windows" :key="`${w.start}-${w.property_id ?? ''}`" class="win">
              <span class="rank">{{ i + 1 }}</span>
              <div class="win-body">
                <div class="win-day">{{ fmtWindow(w).day }}</div>
                <div class="muted">{{ fmtWindow(w).time }}<template v-if="w.property && (multiProperty || propertyId === undefined && properties && properties.length > 1)"> · {{ w.property }}</template></div>
              </div>
              <span class="win-p" data-test="win-p"><b>{{ sitPct(w.p) }}</b><span class="win-p-label"> chance of a visit</span></span>
            </div>
            <div v-if="!windows.length && result?.stale" class="pad muted">No good windows left in this saved forecast. It updates when you have signal or your server is back.</div>
            <div v-else-if="!windows.length" class="pad muted">No good windows in shooting light this week.</div>
            <div v-if="current?.usual" class="pad muted small">
              Chance of at least one visit in the 2 hours. A usual hour in shooting light: {{ pct(current.usual) }}.
              <template v-if="typeof current.recent_per_day === 'number'"> Lately {{ perDay(current.recent_per_day) }} a day.</template>
            </div>
          </UiSection>

          <UiSection v-if="grid.length" :title="`Next ${grid.length} days${gridProperty ? ' · ' + gridProperty : ''}`">
            <div class="pad muted small grid-head" data-test="grid-which">
              <span><b>Tap a square</b> to see that hour.</span>
              <label v-if="multiProps" class="grid-prop">
                Showing:
                <select :value="gridPropertyId" aria-label="Property the grid shows" data-test="grid-property" @change="pickProperty">
                  <option v-for="p in properties!" :key="p.property_id" :value="p.property_id">{{ p.name }}</option>
                </select>
              </label>
            </div>
            <div v-if="gridPickLabel" class="grid-bubble" role="status" data-test="grid-bubble">{{ gridPickLabel }}</div>
            <div class="grid">
              <div v-for="d in grid" :key="d.date" class="grid-row">
                <span class="grid-day">{{ d.label }}</span>
                <div class="cells">
                  <button
                    v-for="h in d.hours"
                    :key="h.hour"
                    type="button"
                    class="cell"
                    :class="{ past: h.past, picked: gridPick === `${d.date}|${h.hour}` }"
                    :style="{ background: cellColor(h, d.best), gridColumn: h.hour + 1 }"
                    :aria-label="gridHourLabel(d.date, h)"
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

        <UiSection v-if="showActivity" title="Activity">
          <UiRow icon="history" label="Recent activity" sub="Visits and sightings, text only (no photos)" @click="openActivity()" />
          <UiRow
            icon="calendar-month-outline"
            label="Season log"
            :sub="canSeePhotos(pairing) ? 'Each day’s visits, with their photos' : 'Each day’s visits, text only (no photos)'"
            data-test="season-row"
            @click="openActivity('season')"
          />
        </UiSection>

        <UiSection v-if="notes.length" title="Notes">
          <p v-for="(n, i) in notes" :key="i" class="pad note-line">{{ n }}</p>
        </UiSection>
      </template>

      <template v-if="admin">
        <UiSection title="Server">
          <template v-if="status">
            <div v-if="updateNotice" class="update-notice">
              <UiRow
                class="update-notice-row"
                icon="update"
                icon-color="var(--ch-brand-ink)"
                :label="updateNotice"
                sub="Tap for the steps to update your server"
                data-test="update-notice"
                @click="openUpdateHowTo"
              />
              <button type="button" class="update-x" aria-label="Hide until the next version" data-test="update-notice-hide" @click="hideUpdateNotice">
                <MdiIcon name="close" :size="20" color="var(--ch-sub)" />
              </button>
            </div>
            <UiRow label="Photos up to" :value="dayOnly(status.data_as_of)" />
            <UiRow label="Forecast built" :value="dayOnly(status.forecast_built_at)" />
            <UiRow
              v-if="status.queue"
              label="Photo queue"
              :value="`${status.queue.pending ?? 0} waiting${status.queue.errors ? ` · ${status.queue.errors} failed` : ''}`"
            />
            <UiRow v-if="status.location_set === false" icon="alert-outline" label="No location set: no weather forecast" />
            <UiRow
              v-if="waitingNote"
              icon="alert-outline"
              :label="waitingNote"
              sub="Pick one in Server settings → Folders & cameras."
              data-test="waiting-for-camera"
              @click="opening || openSettings()"
            />
            <UiRow v-for="c in status.cameras ?? []" :key="c.camera" icon="cctv" :label="statusLabels.get(c.camera) ?? (c.name || c.camera)" :value="`${(c.photos ?? 0).toLocaleString()} ${c.photos === 1 ? 'photo' : 'photos'}`" :sub="c.last_photo ? `Last photo: ${dayOnly(c.last_photo)}` : undefined" />
            <UiRow v-if="update.enabled !== null" icon="update" :label="UPDATE_CHECK_LABEL" :sub="UPDATE_CHECK_SUB" data-test="update-check-row">
              <template #right><UiSwitch :model-value="update.enabled === true" :label="UPDATE_CHECK_LABEL" data-test="update-check-switch" @update:model-value="toggleUpdateCheck" /></template>
            </UiRow>
          </template>
          <UiRow icon="calendar-check-outline" :label="logging ? 'Logging…' : 'Log a visit'" sub="Feed refill or check: people at the spot change the odds" @click="logging || forecastServer.blocked || addVisit()" />
          <UiRow icon="share-variant" label="Share with someone" sub="Make a read-only key for a hunting buddy" @click="push('/forecast/share')" />
          <UiRow icon="upload" label="Upload photos" sub="Send trail-camera photos from this phone to your server" data-test="upload-row" @click="push('/forecast/upload')" />
          <UiRow icon="harddisk" label="Photos & storage" sub="Drive space, SFTP inbox and SD card copies" @click="push('/forecast/storage')" />
          <UiRow icon="cog-outline" :label="opening ? 'Opening…' : 'Server settings'" sub="The server's own settings page, signed in as admin" data-test="server-settings" @click="opening || openSettings()" />
          <UiRow icon="open-in-new" label="Open web control panel" sub="Cameras, share keys and settings, in your browser" @click="openPanel" />
        </UiSection>
      </template>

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
.update-notice {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--ch-line);
}
.update-notice .update-notice-row {
  flex: 1;
  min-width: 0;
  border-bottom: 0;
  padding-right: 4px;
}
.update-x {
  flex: none;
  width: 44px;
  height: 44px;
  margin-right: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: none;
}
.update-x:active {
  background: var(--ch-soft);
}
.setup-guide-note {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.45;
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
.conn {
  margin: 8px 16px 0;
  font-size: 12px;
  color: var(--ch-sub);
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
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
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
.grid-prop select {
  font: inherit;
  font-weight: 600;
  color: var(--ch-ink);
  background: none;
  border: 0;
  border-bottom: 1px solid var(--ch-sub);
  padding: 2px 0;
  max-width: 60vw;
}
.grid-bubble {
  margin: 0 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #222;
  color: #fff;
  font-size: 15px;
  font-weight: 600;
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
