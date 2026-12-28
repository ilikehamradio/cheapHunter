<script setup lang="ts">
/**
 * A Trail Camera spot linked to a camera on your forecast server: that camera's odds and next best sit, its last 14
 * days of visits (keys with activity; counted as the Season log counts them, from its season log), recent photos (keys with photos, Android app only), and buttons to the
 * Forecast and Season log screens for that camera. Fetched while the spot is open; nothing is saved with the spot.
 *
 * A camera the server no longer has, or this key may no longer see (403/404, or missing from the camera list),
 * shows "No longer on your server" with Unlink. Admin only: compare with the server's location and facing, and
 * copy one way or the other, each after a confirm that says which copy wins. Never synced on its own.
 */
import { computed, onUnmounted, ref, watch } from 'vue';
import { choose, confirmDialog, promptDialog, showAlert, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { hasFacts, partLines } from '../lib/deerTimes';
import { effectiveFov, facingLabel } from '../lib/facing';
import {
  ACTIVITY_NOTICE, animalOrder, bestWindows, cachedForecast, canSeeActivity, explainError, fmtWindow, forecastServer,
  getCameraViews, loadForecast, RANGE_MAX_M, RANGE_MIN_M, saveCameraPlace, saveCameraRange, setCameraView, sitWords, pctPending, windowPct, supportsFacing, supportsFov,
  supportsViews, upcomingWindows, type CameraViews, type ForecastResponse, type ServerProperty,
} from '../lib/forecastServer';
import { formatDistance } from '../lib/geo';
import { HttpError } from '../lib/platform/http';
import type { Waypoint } from '../lib/markups';
import {
  canSeePhotos, canSeeSeason, dayCounts, fmtDay, getSeason, lastDays, latestPhotos, PhotoUrls, photosNeedApp, recentTotals, serverToday, spottedIn,
  WEB_PHOTOS_NOTE, type Season,
} from '../lib/serverPhotos';
import { photoNotice } from '../lib/shareAccess';
import { settings } from '../lib/settings';
import { camerasWithPlace, placeDiff } from '../lib/spotLink';
import UiButton from './ui/UiButton.vue';
import UiRow from './ui/UiRow.vue';
import WeatherCredit from './WeatherCredit.vue';

const props = defineProps<{
  spot: Waypoint;
  properties: ServerProperty[] | null;
  /** The camera list was just fetched from the server (not only the saved copy). */
  propertiesFresh?: boolean;
  /** The camera list fetch has finished (fetched, or failed: offline). The panel loads only then. */
  checked?: boolean;
}>();
const emit = defineEmits<{ unlink: []; adopt: [p: Partial<Pick<Waypoint, 'lat' | 'lon' | 'facing' | 'fov'>>]; saved: [] }>();
const { push } = useNav();

const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');
const cam = computed(() => props.spot.serverCamera!);
const cams = computed(() => camerasWithPlace(props.properties));
const info = computed(() => cams.value.find((c) => c.camera === cam.value));
const name = computed(() => info.value?.name ?? cam.value);

const fc = ref<ForecastResponse | null>(null);
const stale = ref(false);
/** The last 14 days at this camera, in visits (the Season log's unit): per day, oldest first, and per animal. */
const sightings = ref<{ days: { day: string; visits: number }[]; labels: { group: string; name: string; visits: number }[]; total: number } | null>(null);
const thumbs = ref<{ url: string; day: string; name: string }[]>([]);
const loading = ref(false);
const err = ref<string | null>(null);
const goneByError = ref(false);
/** Gone: the server said 403/404 for it, or a fresh camera list doesn't have it. */
const gone = computed(() => goneByError.value || (!!props.propertiesFresh && !!props.properties && !info.value));
const showActivity = computed(() => canSeeActivity(pairing.value));
const showSeason = computed(() => canSeeSeason(pairing.value));
const photosAllowed = computed(() => canSeePhotos(pairing.value));
const photosHere = computed(() => photosAllowed.value && !photosNeedApp());
let urls = new PhotoUrls(3);

/** The top animals' next best sit at this camera (at most three). */
const sits = computed(() => {
  const f = fc.value;
  if (!f) return [];
  return animalOrder(f)
    .slice(0, 3)
    .map((a) => ({ key: a, name: f.animals[a].name, counts: hasFacts(f.animals[a]) ? partLines(f.animals[a].odds) : null, usual: f.animals[a].usual, showPct: f.animals[a].show_pct, next: upcomingWindows(bestWindows(f, a))[0] }))
    .filter((x) => (x.counts ? x.counts.length : x.next || typeof x.usual === 'number'));
});
type Sit = (typeof sits.value)[number];
/** The next best sit's % as shown: the server's own (windowPct), none while its check hasn't found them reliable. */
const nextPct = (s: Sit) => (!s.next || s.showPct === false ? null : windowPct(s.next));
/** How it compares with usual, in words (the server's ratio), lower case; null on an older server without "usual". */
const nextOdds = (s: Sit) => (s.next ? (sitWords(s.next.p, s.usual, null, s.next.ratio).odds?.toLowerCase() ?? null) : null);
const maxDay = computed(() => Math.max(1, ...(sightings.value?.days.map((d) => d.visits) ?? [1])));

const status = (e: unknown) => (e instanceof HttpError ? e.status : 0);

async function load() {
  if (!pairing.value || !cam.value || gone.value) return;
  loading.value = true;
  err.value = null;
  goneByError.value = false;
  const sel = { cameras: [cam.value] };
  if (!fc.value) {
    const c = await cachedForecast(sel);
    if (c) [fc.value, stale.value] = [c.forecast, true];
  }
  const [f, ...rest] = await Promise.allSettled<unknown>([
    loadForecast(sel).then((r) => {
      fc.value = r.forecast;
      stale.value = r.stale;
      if (r.stale && r.error) err.value = r.error;
    }),
    showActivity.value || photosHere.value ? loadSeason() : null,
  ]);
  // the forecast for one camera: 403 (this key may not see it) or 404 (no such camera) means it's gone; the
  // sightings and photos may be refused for their own scope, so only their 404 says so
  if (f.status === 'rejected') {
    if ([403, 404].includes(status(f.reason))) goneByError.value = true;
    else {
      err.value = explainError(f.reason);
      if (status(f.reason) === 401) fc.value = null;
    }
  }
  for (const r of rest) {
    if (r.status !== 'rejected') continue;
    if (status(r.reason) === 404) goneByError.value = true;
    else if (!err.value) err.value = explainError(r.reason);
  }
  if (goneByError.value) {
    fc.value = null;
    sightings.value = null;
    clearThumbs();
  }
  loading.value = false;
}

/** This camera's season log, once: its last 14 days in visits, and its newest photos. */
async function loadSeason() {
  const s = await getSeason({ cameras: [cam.value] });
  if (showActivity.value) {
    const days = lastDays(serverToday(s.tz));
    const c = dayCounts(s).visits;
    sightings.value = { days: [...days].reverse().map((day) => ({ day, visits: c[day] ?? 0 })), labels: spottedIn(s, days), total: recentTotals(s, days).all };
  }
  if (photosHere.value) await loadPhotos(s);
}

async function loadPhotos(s: Season) {
  clearThumbs();
  const list = latestPhotos(s, 6);
  const got = await Promise.allSettled(list.map((v) => urls.get(v.photo!, 'thumb')));
  thumbs.value = got.flatMap((g, i) => (g.status === 'fulfilled' ? [{ url: g.value, day: fmtDay(list[i].start.slice(0, 10)), name: list[i].name }] : []));
}
function clearThumbs() {
  urls.clear();
  urls = new PhotoUrls(3);
  thumbs.value = [];
}
onUnmounted(() => urls.clear());
watch(() => [cam.value, pairing.value?.url, pairing.value?.token, props.checked], () => {
  if (props.checked === false) return; // the camera list is still loading: it may say the camera is gone
  fc.value = null;
  sightings.value = null;
  clearThumbs();
  void load();
}, { immediate: true });

function query() {
  const q = new URLSearchParams({ camera: cam.value });
  if (info.value) q.set('property', String(info.value.property_id));
  return q.toString();
}
const openForecast = () => push(`/forecast?${query()}`);
const openSeason = () => push(`/forecast/season?${query()}`);

// ---------- admin: the server's location, facing and field of view ----------
const facingOk = computed(() => supportsFacing(props.properties));
/** Field of view: only on servers that keep it (and facing). null on either side: the camera type's default. */
const fovOk = computed(() => facingOk.value && supportsFov(props.properties));
const diff = computed(() => (info.value ? placeDiff(props.spot, info.value) : null));
const fovText = (f: number | null | undefined) => `${effectiveFov('camera', f)}° view`;
const serverLine = computed(() => {
  const c = info.value;
  if (!c || !diff.value) return '';
  const where = diff.value.serverHasNoPlace ? 'No location' : diff.value.moved ? `${formatDistance(diff.value.meters!, settings.units)} from this spot` : 'At this spot';
  const facing = !facingOk.value ? '' : c.facing == null ? ' · no facing' : ` · facing ${facingLabel(c.facing)}${fovOk.value ? `, ${fovText(c.fov)}` : ''}`;
  return `${where}${facing}`;
});
const angleDiffers = computed(() => !!diff.value && ((facingOk.value && diff.value.facingDiffers) || (fovOk.value && diff.value.fovDiffers)));
const canSave = computed(() => !!diff.value && (diff.value.serverHasNoPlace || diff.value.moved || angleDiffers.value));
const canAdopt = computed(
  () => !!diff.value && !diff.value.serverHasNoPlace && (diff.value.moved || (angleDiffers.value && info.value?.facing != null)),
);
const saveTitle = computed(() => (facingOk.value ? 'Save location and facing to the server' : 'Save location to the server'));
const saving = ref(false);

async function saveToServer() {
  const s = props.spot;
  const angle = s.facing == null ? 'not set' : `${facingLabel(s.facing)}${fovOk.value ? `, ${fovText(s.fov)}` : ''}`;
  const what = facingOk.value ? `location and facing (${angle})` : 'location';
  const msg =
    `This spot's copy wins: the server's ${what} for "${name.value}" is replaced with this spot's. ` +
    `The spot on this phone doesn't change.${facingOk.value ? '' : ' This server doesn’t keep a facing: update it to save that too.'}`;
  if (!(await confirmDialog('Save to the server?', msg, 'Save to server'))) return;
  saving.value = true;
  try {
    await saveCameraPlace(cam.value, {
      lat: s.lat,
      lon: s.lon,
      ...(facingOk.value ? { facing: s.facing } : {}),
      ...(fovOk.value ? { fov: s.fov } : {}),
    });
    await toast('Saved to the server');
    emit('saved');
    void loadViews(); // a new location or facing may change which cameras watch the same spot
  } catch (e) {
    await showAlert("Couldn't save to the server", explainError(e));
  } finally {
    saving.value = false;
  }
}
// ---------- admin: which cameras watch the same spot, and how far this one sees ----------
// The server works them out from each camera's location, facing, field of view and range; "Same spot as" set by hand
// always wins. Sightings from cameras that watch the same spot count as one visit. One tap opens the choices, one
// tap picks: the sheet closes itself and the row shows the new setting with a small spinner until the server has it.
const viewsOk = computed(() => admin.value && supportsViews(props.properties));
const views = ref<CameraViews | null>(null);
const viewBusy = ref(false);
async function loadViews() {
  if (!viewsOk.value || gone.value) return;
  try {
    views.value = await getCameraViews();
  } catch {
    views.value = null; // offline or an older server: the rows just don't show
  }
}
watch(() => [cam.value, viewsOk.value, pairing.value?.url], () => void loadViews(), { immediate: true });
const myView = computed(() => views.value?.cameras[cam.value] ?? null);
const myGroup = computed(() => (myView.value?.group == null ? null : views.value!.groups[myView.value.group] ?? null));
const mates = computed(() => (myGroup.value ? myGroup.value.cameras.filter((c) => c !== cam.value).map((c) => cams.value.find((x) => x.camera === c)?.name ?? c) : []));
const viewValue = computed(() => (mates.value.length ? mates.value.join(', ') : 'No other camera'));
const viewSub = computed(() => {
  const v = myView.value;
  if (!v) return undefined;
  if (v.view === 'own') return 'Set by hand: counted on its own';
  if (v.view === 'hand') return 'Set by hand: their sightings count as one visit';
  if (!v.placed) return 'From the map, once the server has its location and facing';
  return mates.value.length ? 'From the map: their sightings count as one visit' : 'From the map: no other view overlaps';
});
async function pickView() {
  if (viewBusy.value || !views.value) return;
  const others = cams.value.filter((c) => c.camera !== cam.value);
  const many = (props.properties?.length ?? 0) > 1;
  const propName = (id: number) => props.properties?.find((p) => p.property_id === id)?.name;
  // the setting now is marked with a check (and says "now"), so the sheet shows where things stand
  const v = myView.value?.view ?? 'auto';
  const handMates = v === 'hand' ? new Set(myGroup.value?.cameras ?? []) : new Set<string>();
  const mark = (on: boolean, icon: string, sub?: string) => (on ? { icon: 'check', sub: sub ? `${sub} · now` : 'Now' } : { icon, sub });
  const pick = await choose<string>(`Same spot as “${name.value}”`, [
    { text: 'Work it out from the map', value: 'auto', ...mark(v === 'auto', 'map-outline', 'From where the cameras are and which way they face') },
    { text: 'No other camera', value: 'own', ...mark(v === 'own', 'cctv', 'Count its sightings on their own') },
    ...others.map((c) => ({ text: c.name, value: `same:${c.camera}`, ...mark(handMates.has(c.camera), 'binoculars', many ? propName(c.property_id) : undefined) })),
  ], { subHeader: 'Sightings from cameras that watch the same spot count as one visit.' });
  if (pick === (v === 'auto' ? 'auto' : v === 'own' ? 'own' : null)) return; // already set: nothing to send
  if (!pick) return;
  viewBusy.value = true;
  try {
    views.value = pick.startsWith('same:') ? await setCameraView(cam.value, 'same', pick.slice(5)) : await setCameraView(cam.value, pick as 'auto' | 'own');
  } catch (e) {
    await showAlert("Couldn't save to the server", explainError(e));
  } finally {
    viewBusy.value = false;
  }
}
const rangeNow = computed(() => myView.value?.range_m ?? null);
const rangeText = computed(() => {
  const m = rangeNow.value ?? views.value?.default_range_m ?? 30;
  return `${formatDistance(m, settings.units)}${rangeNow.value == null ? ' (usual)' : ''}`;
});
const rangeBusy = ref(false);
async function pickRange() {
  if (rangeBusy.value || !views.value) return;
  const usual = views.value.default_range_m;
  const presets = [15, 20, usual, 45, 60].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  const pick = await choose<string>(`How far “${name.value}” sees`, [
    ...presets.map((m) => ({ text: formatDistance(m, settings.units) + (m === usual ? ' (usual for a trail camera)' : ''), value: m === usual ? 'usual' : String(m) })),
    { text: 'Another distance…', value: 'type', icon: 'keyboard-outline' },
  ], { subHeader: 'How far it notices animals (trigger and flash). Used to tell which cameras watch the same spot.' });
  if (!pick) return;
  let m: number | null = pick === 'usual' ? null : Number(pick);
  if (pick === 'type') {
    // typed in the app's units (feet or meters); the server keeps whole meters
    const ft = settings.units !== 'metric', k = ft ? 3.28084 : 1, unit = ft ? 'feet' : 'meters';
    const lo = Math.ceil(RANGE_MIN_M * k), hi = Math.floor(RANGE_MAX_M * k);
    const typed = await promptDialog(`How far, in ${unit} (${lo} to ${hi})`, { value: String(Math.round((rangeNow.value ?? usual) * k)), okText: 'Save' });
    if (typed === null) return;
    m = Math.round(Number(typed) / k);
    if (!typed.trim() || !Number.isFinite(m) || m < RANGE_MIN_M || m > RANGE_MAX_M) {
      await showAlert('Not saved', `Use a number of ${unit} from ${lo} to ${hi}.`);
      return;
    }
  }
  rangeBusy.value = true;
  try {
    await saveCameraRange(cam.value, m);
    await loadViews();
  } catch (e) {
    await showAlert("Couldn't save to the server", explainError(e));
  } finally {
    rangeBusy.value = false;
  }
}

async function useServers() {
  const c = info.value!;
  const take: Partial<Pick<Waypoint, 'lat' | 'lon' | 'facing' | 'fov'>> = {};
  if (diff.value!.moved) Object.assign(take, { lat: c.lat!, lon: c.lon! });
  if (facingOk.value && c.facing != null) {
    if (diff.value!.facingDiffers) take.facing = c.facing;
    if (fovOk.value && diff.value!.fovDiffers) take.fov = c.fov ?? null;
  }
  const angle = [take.facing !== undefined ? `facing (${facingLabel(take.facing)})` : '', take.fov !== undefined ? `field of view (${fovText(take.fov)})` : ''];
  const parts = [take.lat !== undefined ? 'location' : '', ...angle].filter(Boolean).join(' and ');
  const msg = `The server's copy wins: this spot's ${parts} is replaced with what the server has for "${name.value}". Tap Save on the spot to keep it. The server doesn't change.`;
  if (!(await confirmDialog("Use the server's copy?", msg, 'Use server’s'))) return;
  emit('adopt', take);
}
</script>

<template>
  <div class="camlink" data-test="camlink-panel">
    <template v-if="gone">
      <UiRow icon="cctv-off" label="No longer on your server" :sub="`“${name}” was removed from the server, or this key can't see it anymore.`" data-test="camlink-gone" />
      <div class="pad">
        <UiButton title="Unlink" kind="secondary" icon="link-variant-off" data-test="camlink-unlink" @click="emit('unlink')" />
      </div>
    </template>
    <template v-else>
      <UiRow icon="cctv" :label="name" :sub="info ? (properties && properties.length > 1 ? properties.find((p) => p.property_id === info!.property_id)?.name : undefined) : undefined" data-test="camlink-name">
        <template #right>
          <span v-if="loading" class="spinner" aria-label="Loading" />
          <button class="unlink" data-test="camlink-unlink" @click="emit('unlink')">Unlink</button>
        </template>
      </UiRow>
      <p v-if="err" class="note warn" data-test="camlink-error">{{ err }}{{ stale && fc ? ' Showing the last saved forecast.' : '' }}</p>

      <div class="block">
        <div class="head">{{ sits.some((s) => s.counts) ? 'Lately at this camera' : 'Forecast at this camera' }}</div>
        <div v-if="sits.length" class="sits" data-test="camlink-sits">
          <div v-for="s in sits" :key="s.key" class="sit">
            <div class="animal">{{ s.name }}</div>
            <!-- a newer server: plain counts by time of day, nothing predicted -->
            <template v-if="s.counts">
              <div v-for="p in s.counts" :key="p.id" class="when" data-test="camlink-count">{{ p.name }}, {{ p.time }}: <b>{{ p.count }}</b></div>
            </template>
            <div v-else-if="s.next" class="when">
              Next best sit: {{ fmtWindow(s.next).day }}, {{ fmtWindow(s.next).time }} ·
              <!-- the server's own % first (none while it isn't reliable yet: "not enough data yet"), then how it
                   compares with usual, as on the best-sit cards -->
              <template v-if="nextPct(s) !== null"><b>{{ nextPct(s) }}%</b>{{ nextOdds(s) ? `, ${nextOdds(s)}` : ' chance of a visit' }}</template>
              <template v-else>{{ pctPending(fc, fc?.animals[s.key]) ? 'checking…' : 'not enough data yet' }}{{ nextOdds(s) ? `, ${nextOdds(s)}` : '' }}</template>
            </div>
            <div v-else class="when muted">No good sit in the forecast</div>

          </div>
        </div>
        <div v-else-if="!loading" class="muted small">No forecast for this camera yet.</div>
        <p v-if="sits.length" class="note small" data-test="camlink-forecast-note">
          {{ sits.some((s) => s.counts) ? "Counted from this camera's photos. A guide, not a promise." : 'A guess from your own camera history and the weather, not a promise.' }} Shooting hours are approximate: check your state's regulations.
          <WeatherCredit source="open-meteo" />, via your server.
        </p>
      </div>

      <div v-if="showActivity" class="block" data-test="camlink-sightings">
        <div class="head">Visits, last 14 days</div>
        <template v-if="sightings">
          <div class="bars" :aria-label="`${sightings.total} visit${sightings.total === 1 ? '' : 's'} in 14 days`">
            <div v-for="d in sightings.days" :key="d.day" class="bar" :title="`${fmtDay(d.day)}: ${d.visits}`">
              <span :style="{ height: `${Math.round((d.visits / maxDay) * 100)}%` }" :class="{ zero: !d.visits }" />
            </div>
          </div>
          <div class="bar-axis muted"><span>{{ fmtDay(sightings.days[0].day) }}</span><span>Today</span></div>
          <div class="labels">
            <span v-if="!sightings.labels.length" class="muted small">None</span>
            <span v-for="l in sightings.labels.slice(0, 6)" :key="l.group" class="label">{{ l.name }} <b>{{ l.visits }}</b></span>
          </div>
        </template>
        <p class="note small">{{ ACTIVITY_NOTICE }}</p>
      </div>

      <div v-if="photosAllowed" class="block" data-test="camlink-photos">
        <div class="head">Recent photos</div>
        <p v-if="!photosHere" class="note small" data-test="camlink-photos-app-only">{{ WEB_PHOTOS_NOTE }}</p>
        <template v-else>
          <div v-if="thumbs.length" class="thumbs">
            <button v-for="t in thumbs" :key="t.url" class="thumb" :aria-label="`${t.name}, ${t.day}`" @click="openSeason">
              <img :src="t.url" alt="" />
              <span>{{ t.day }}</span>
            </button>
          </div>
          <div v-else-if="!loading" class="muted small">No photos yet.</div>
          <p v-if="!admin" class="note small">{{ photoNotice(pairing) }}</p>
        </template>
      </div>

      <div class="actions">
        <UiButton style="flex: 1" title="Open in Forecast" kind="secondary" icon="paw" data-test="camlink-forecast" @click="openForecast" />
        <UiButton v-if="showSeason" style="flex: 1" title="Season log" kind="secondary" icon="calendar-month-outline" data-test="camlink-season" @click="openSeason" />
      </div>

      <template v-if="admin && info">
        <UiRow icon="server-network" label="On the server" :value="serverLine" data-test="camlink-server-place" />
        <template v-if="viewsOk && views">
          <UiRow icon="binoculars" label="Same spot as" :value="viewValue" :sub="viewSub" data-test="camlink-view" @click="pickView">
            <template v-if="viewBusy" #right><span class="spinner" aria-label="Saving" /></template>
          </UiRow>
          <UiRow icon="ruler" label="Sees up to" :value="rangeText" data-test="camlink-range" @click="pickRange">
            <template v-if="rangeBusy" #right><span class="spinner" aria-label="Saving" /></template>
          </UiRow>
        </template>
        <div v-if="canSave || canAdopt" class="actions col">
          <UiButton v-if="canSave" :title="saveTitle" kind="secondary" icon="upload" :loading="saving" data-test="camlink-save" @click="saveToServer" />
          <UiButton v-if="canAdopt" title="Use the server’s copy on this spot" kind="ghost" icon="download" data-test="camlink-adopt" @click="useServers" />
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.pad {
  padding: 12px;
}
.unlink {
  border: 0;
  background: none;
  color: var(--ch-danger);
  font: inherit;
  font-weight: 600;
  padding: 4px 0 4px 8px;
}
.block {
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.head {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ch-sub);
  margin-bottom: 6px;
}
.sits {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.animal {
  font-weight: 700;
}
.when {
  font-size: 14px;
}
.usual,
.small {
  font-size: 12px;
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 44px;
}
.bar {
  flex: 1;
  height: 100%;
  display: flex;
  align-items: flex-end;
}
.bar span {
  display: block;
  width: 100%;
  min-height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--ch-brand);
}
.bar span.zero {
  background: var(--ch-line);
}
.bar-axis {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  margin-top: 2px;
}
.labels {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 8px;
  font-size: 14px;
}
.thumbs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}
.thumb {
  position: relative;
  padding: 0;
  border: 0;
  background: none;
}
.thumb img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  display: block;
  border-radius: 6px;
}
.thumb span {
  position: absolute;
  left: 4px;
  bottom: 4px;
  font-size: 10px;
  color: #fff;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 4px;
  padding: 1px 4px;
}
.note {
  margin: 8px 0 0;
  color: var(--ch-sub);
  line-height: 1.4;
}
.note.warn {
  margin: 8px 14px 0;
  color: var(--ch-danger);
}
.actions {
  display: flex;
  gap: 8px;
  padding: 12px;
}
.actions.col {
  flex-direction: column;
  padding-top: 0;
}
.spinner {
  width: 16px;
  height: 16px;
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
