<script setup lang="ts">
/**
 * "Cameras and accuracy" (the owner only): when each camera ran and what isn't known, what was logged about it, the feeder's
 * changes, and how good the forecast has been against plain guesses, week by week, camera by camera and thing by thing. One
 * screen for the phone app and the server's own pages. A part an older server doesn't send is left out.
 */
import { IonRefresher, IonRefresherContent, onIonViewWillEnter } from '@ionic/vue';
import { computed, ref, shallowRef } from 'vue';
import CoverageCamera from '../components/CoverageCamera.vue';
import CoverageLine from '../components/CoverageLine.vue';
import FactorList from '../components/FactorList.vue';
import PlaceAccuracy from '../components/PlaceAccuracy.vue';
import SaidSeen from '../components/SaidSeen.vue';
import WeeklyAccuracy from '../components/WeeklyAccuracy.vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiCols from '../components/ui/UiCols.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { showAlert, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { useUnsaved } from '../composables/unsaved';
import { checksOf, coverageOf, logOf, type Check, type Coverage } from '../lib/accuracy';
import { named, WEEKS_MIN } from '../lib/accuracyParts';
import { adminRequest, EVENT_KINDS, explainError, forecastServer, loadPairing, localIso, logVisit, type VisitKind } from '../lib/forecastServer';
import { deleteJson, getJson, HttpError } from '../lib/platform/http';
import { savedWords } from '../lib/visitLog';

const { push } = useNav();
const admin = computed(() => forecastServer.pairing?.role === 'admin');
const cov = shallowRef<Coverage | null>(null);
const checks = shallowRef<Check[]>([]);
const trips = shallowRef<unknown>([]);
const loading = ref(false);
const error = ref('');
/** The cameras came, the check didn't: said in its own place, the rest still shows. */
const checkError = ref('');
const old = ref(false);
const picked = ref('');
let shownFor = '';

const get = async (path: string) => {
  const { url, headers } = await adminRequest(path);
  return getJson(url, { headers, timeoutMs: 30000 });
};
let run = 0;
async function load() {
  if (!admin.value) return;
  const mine = ++run;
  loading.value = true;
  try {
    // the screen stands on the cameras; the check and the log can each fail without taking them along
    const later = <T,>(p: Promise<T>) => p.then((value) => ({ value, error: null }), (e: unknown) => ({ value: null, error: e }));
    const [c, k, t] = await Promise.all([get('/coverage'), later(get('/forecast/check')), later(get('/refills'))]);
    if (mine !== run) return;
    const next = coverageOf(c);
    if (!next) throw new Error('The server sent something this screen can’t show.');
    cov.value = next;
    if (!k.error) checks.value = checksOf(k.value) ?? [];
    checkError.value = k.error && !(k.error instanceof HttpError && k.error.status === 404) ? explainError(k.error) : '';
    if (!t.error) trips.value = t.value;
    if (!checks.value.some((x) => x.key === picked.value)) picked.value = checks.value[0]?.key ?? '';
    error.value = t.error ? `Couldn’t load your trips. ${explainError(t.error)}` : '';
    old.value = false;
  } catch (e) {
    if (mine !== run) return;
    old.value = e instanceof HttpError && e.status === 404;
    error.value = old.value ? '' : explainError(e);
  } finally {
    if (mine === run) loading.value = false;
  }
}
onIonViewWillEnter(async () => {
  if (!forecastServer.loaded) await loadPairing();
  const who = `${forecastServer.pairing?.url} ${forecastServer.pairing?.token}`;
  if (who !== shownFor) {
    shownFor = who;
    cov.value = null;
    checks.value = [];
    trips.value = [];
    old.value = false;
    error.value = checkError.value = '';
  }
  await load();
});
async function refresh(ev: CustomEvent) {
  await load();
  (ev.target as unknown as { complete?: () => void } | null)?.complete?.();
}

const cams = computed(() => cov.value?.cameras ?? []);
const running = computed(() => cams.value.filter((c) => c.tone === 'ok').length);
const manyProps = computed(() => (cov.value?.properties.length ?? 0) > 1);
const propName = (id: number | null) => cov.value?.properties.find((p) => p.id === id)?.name;
const nameOf = (id: string) => cams.value.find((c) => c.camera === id)?.name;
const log = computed(() => logOf(trips.value, nameOf));
const allLog = ref(false);
const shownLog = computed(() => (allLog.value ? log.value : log.value.slice(0, 8)));
const check = computed(() => checks.value.find((c) => c.key === picked.value) ?? null);

/** The first few cameras, those to look at first, when there are many: a silent one never hides behind "Show all". */
const MANY = 8;
const allCams = ref(false);
const listed = computed(() => (cams.value.length > MANY ? [...cams.value].sort((a, b) => Number(b.tone === 'wait') - Number(a.tone === 'wait')) : cams.value));
/** A server that sends its observation sites takes every event and sets who watches the same spot. */
const newer = computed(() => cov.value?.spots !== null && cov.value !== null);
const kinds = computed(() => (newer.value ? EVENT_KINDS : []));
const othersOf = (id: string) => (newer.value ? cams.value.filter((c) => c.camera !== id).map((c) => ({ id: c.camera, name: c.name, sub: (manyProps.value && propName(c.propertyId)) || '' })) : []);
const shared = computed(() => (cov.value?.spots ?? []).filter((s) => s.cameras.length > 1));
const alone = computed(() => (cov.value?.spots ?? []).length - shared.value.length);
const near = computed(() => cov.value?.changes ?? []);

/** Each camera's forms: each keeps what was typed while it's folded. */
type Cam = InstanceType<typeof CoverageCamera>;
const camEls = new Map<string, Cam>();
const keep = (id: string) => (el: unknown) => void (el ? camEls.set(id, el as Cam) : camEls.delete(id));
useUnsaved(() => [...camEls.values()].some((c) => c.dirty()), () => camEls.forEach((c) => c.close()));
const saving = ref(false);
async function save(id: string, v: { ts: Date; note: string; propertyId?: number; camera?: string; kind: VisitKind }) {
  saving.value = true;
  try {
    await logVisit(localIso(v.ts), v.note, v.propertyId, { camera: v.camera, kind: v.kind });
    camEls.get(id)?.done();
    await Promise.all([toast(savedWords(v.kind, v.camera ? nameOf(v.camera) : undefined)), load()]);
  } catch (e) {
    await showAlert("Couldn't save it", explainError(e));
  } finally {
    saving.value = false;
  }
}
async function spotSaved(id: string) {
  camEls.get(id)?.spotDone();
  await Promise.all([toast('Saved. The forecast updates shortly.'), load()]);
}

/** From the summary to a part further down. */
function jump(id: string) {
  const el = document.getElementById(id), calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el?.focus?.({ preventScroll: true });
  el?.scrollIntoView?.({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}
const summary = computed(() => {
  const silent = cams.value.filter((c) => c.asks).map((c) => c.name);
  return `${running.value} of ${cams.value.length} sending photos${silent.length ? `. Silent: ${named(silent)}` : ''}`;
});
const deleting = ref<number | null>(null);
async function remove(id: number) {
  if (deleting.value !== null) return;
  deleting.value = id;
  try {
    const { url, headers } = await adminRequest(`/refills/${id}`);
    await deleteJson(url, { headers, timeoutMs: 30000 });
    await load();
  } catch (e) {
    await showAlert("Couldn't delete it", explainError(e));
  } finally {
    deleting.value = null;
  }
}
const seasonOf = (c: Coverage['cameras'][number]) =>
  push(`/forecast/season?${new URLSearchParams({ ...(c.propertyId === null ? {} : { property: String(c.propertyId) }), camera: c.camera })}`);
</script>

<template>
  <AppPage title="Cameras and accuracy">
    <ion-refresher v-if="admin" slot="fixed" @ion-refresh="refresh"><ion-refresher-content /></ion-refresher>
    <UiEmpty v-if="forecastServer.loaded && !admin" icon="cctv" title="Only the owner sees this" body="This screen needs the admin access key." data-test="check-owner-only">
      <UiButton title="Back to the forecast" @click="push('/forecast')" />
    </UiEmpty>
    <UiEmpty v-else-if="old" icon="update" title="Your server needs an update" body="This screen works with a newer CheapHunter Forecast server." data-test="check-old">
      <UiButton title="Try again" icon="refresh" :loading="loading" @click="load" />
    </UiEmpty>
    <template v-else>
      <div v-if="error" class="bad" role="alert" data-test="check-error">{{ error }}<UiButton title="Try again" kind="secondary" icon="refresh" :loading="loading" @click="load" /></div>
      <p v-if="loading && !cov" class="muted wait" role="status">Loading…</p>
      <UiSection v-if="cov && cams.length" title="At a glance" data-test="glance">
        <UiRow icon="cctv" label="Cameras" :sub="summary" type="button" data-test="glance-cameras" @click="jump('check-cameras')" />
        <UiRow v-if="check" icon="chart-box-outline" label="Forecast" :sub="`${check.name}: ${check.short}`" type="button" data-test="glance-forecast" @click="jump('check-forecast')" />
      </UiSection>
      <UiCols v-if="cov">
        <UiSection id="check-cameras" title="When each camera ran" tabindex="-1">
          <p class="in" data-test="cov-lead">
            <template v-if="cams.length">{{ running }} of {{ cams.length }} {{ cams.length === 1 ? 'camera is' : 'cameras are' }} sending photos. A silent camera never counts as “no deer”: those hours are left out.</template>
            <template v-else>No cameras yet. They show here once photos come in.</template>
          </p>
          <div v-if="cams.length && cov.ticks.length" class="axis" aria-hidden="true"><span v-for="t in cov.ticks" :key="t.left" :style="{ left: `${t.left}%` }" :class="{ first: t.left === 0, last: t.left === 100 }">{{ t.label }}</span></div>
          <CoverageCamera
            v-for="(c, i) in listed"
            v-show="allCams || i < MANY"
            :key="c.camera"
            :ref="keep(c.camera)"
            :c="c"
            :property="propName(c.propertyId)"
            :show-property="manyProps"
            :listed="kinds"
            :others="othersOf(c.camera)"
            :saving="saving"
            @save="(v) => save(c.camera, v)"
            @season="seasonOf(c)"
            @spot="spotSaved(c.camera)"
          />
          <button v-if="cams.length > MANY" type="button" class="more" :aria-expanded="allCams" data-test="cams-all" @click="allCams = !allCams">{{ allCams ? 'Show fewer' : `Show all ${cams.length} cameras` }}</button>
          <template v-if="cov.properties.length && cams.length > 1">
            <h3 class="in">All cameras together</h3>
            <div v-for="p in cov.properties" :key="p.id" class="prop" :data-test="`site-${p.id}`">
              <span v-if="manyProps" class="cam-name">{{ p.name }}</span>
              <CoverageLine :bars="p.bars" :marks="p.marks" :label="`${p.name}: watched ${p.covered ?? 'none'} of the time`" />
              <span class="cam-sub">{{ p.text }}</span>
            </div>
          </template>
          <p v-if="cams.length" class="key" aria-hidden="true"><span><i class="k-on" />ran</span><span><i class="k-off" />stopped, as you logged</span><span><i class="k-no" />not known</span><span><i class="k-mark" />a change</span></p>
        </UiSection>

        <UiSection v-if="newer && cams.length > 1" title="Cameras at the same spot" data-test="spots">
          <p v-if="!shared.length" class="in">Each camera watches its own spot. Two at one place? Open a camera above and tap “Same spot as…”, so one visit isn’t counted twice.</p>
          <div v-for="s in shared" :key="s.key" class="prop" data-test="spot">
            <span class="cam-top"><span class="cam-name">{{ s.name }}<small v-if="manyProps && propName(s.propertyId)">{{ propName(s.propertyId) }}</small></span><span :class="['state', s.tone]">{{ s.state }}</span></span>
            <CoverageLine :bars="s.bars" :marks="s.marks" :label="`${s.name}: ${s.watched}`" />
            <span class="cam-sub">{{ s.watched }}</span>
            <span class="cam-sub">{{ s.fresh }}</span>
            <span v-if="named(s.cameras) !== s.name" class="cam-sub">Cameras: {{ s.cameras.join(', ') }}</span>
          </div>
          <p v-if="shared.length && alone" class="in sub">{{ alone === 1 ? 'The other spot has one camera' : `The other ${alone} spots have one camera each` }}: see the lines above.</p>
        </UiSection>

        <UiSection title="Trips and changes">
          <p v-if="!log.length" class="in">Nothing logged yet. Open a camera above to log a change, or use “I was at a camera” on the forecast.</p>
          <div v-for="t in shownLog" :key="t.id" class="log" :data-test="`log-${t.id}`">
            <span class="log-body"><b>{{ t.what }}</b><span class="cam-sub">{{ [t.where || (manyProps && propName(t.propertyId)) || 'Several cameras', t.when].join(' · ') }}</span><span v-if="t.note" class="cam-sub">{{ t.note }}</span></span>
            <button type="button" class="del" :disabled="deleting !== null" :aria-label="`Delete: ${t.what}, ${t.when}`" @click="remove(t.id)">{{ deleting === t.id ? 'Deleting…' : 'Delete' }}</button>
          </div>
          <button v-if="log.length > 8" type="button" class="more" data-test="log-all" @click="allLog = !allLog">{{ allLog ? 'Show fewer' : `Show all ${log.length}` }}</button>
        </UiSection>

        <UiSection v-if="cov.feeders.length" title="Feeder history">
          <div v-for="(f, i) in cov.feeders" :key="i" class="log" data-test="feeder-row">
            <span class="log-body"><b>{{ f.text }}</b><span class="cam-sub">{{ [manyProps ? propName(f.id) : '', f.when].filter(Boolean).join(' · ') }}</span></span>
          </div>
        </UiSection>

        <template #more>
          <UiSection id="check-forecast" title="How good is the forecast?" tabindex="-1">
            <div v-if="checkError" class="bad inner" role="alert" data-test="check-part-error">{{ checkError }}<UiButton title="Try again" kind="secondary" icon="refresh" :loading="loading" @click="load" /></div>
            <p v-if="!check && !checkError" class="in" data-test="check-none">Nothing to check yet: it takes a few weeks of photos.</p>
            <template v-if="check">
              <label v-if="checks.length > 1" class="pick">Animal
                <select v-model="picked" class="ch-input" data-test="check-animal"><option v-for="c in checks" :key="c.key" :value="c.key">{{ c.name }}</option></select>
              </label>
              <p v-if="check.drift" class="in drift" role="note" data-test="check-drift">{{ check.drift }}</p>
              <p :class="['in', 'verdict', check.tone]" data-test="check-verdict">{{ check.verdict }}</p>
              <p v-if="check.adapted" class="in" data-test="check-adapted">{{ check.adapted }}</p>
              <p v-if="check.steady" class="in sub" data-test="check-steady">{{ check.steady }}</p>
              <p v-if="check.lately" class="in" data-test="check-lately">{{ check.lately }}</p>
              <p v-if="check.why" class="in sub" data-test="check-why">{{ check.why }}</p>
              <template v-if="check.against.length">
                <h3 class="in">Against plain guesses</h3>
                <table data-test="check-against">
                  <thead><tr><th>Guessing by</th><th>Error</th><th /></tr></thead>
                  <tbody><tr v-for="a in check.against" :key="a.label" :class="{ own: a.own }"><td>{{ a.label }}</td><td>{{ a.error }}</td><td>{{ a.diff }}</td></tr></tbody>
                </table>
                <p class="in sub">Smaller is better. The same hours for each, always predicted from earlier weeks only.</p>
              </template>
              <details v-if="check.calibration.length" :open="check.weekly.length < WEEKS_MIN" data-test="check-calibration">
                <summary>When it said a chance, how often did it happen?</summary>
                <SaidSeen :rows="check.calibration" />
              </details>
            </template>
          </UiSection>
          <UiSection v-if="check && check.weekly.length" title="Week by week">
            <WeeklyAccuracy v-if="check.weekly.length >= WEEKS_MIN" :key="check.key" :weeks="check.weekly" :changes="near" label="Week by week, what it said against what happened" />
            <p v-else class="in" data-test="weekly-few">{{ check.weekly.length }} of {{ WEEKS_MIN }} weeks so far. The chart shows after {{ WEEKS_MIN }}.</p>
          </UiSection>
          <UiSection v-if="check && check.factors.length" title="What was tested">
            <FactorList :key="check.key" :factors="check.factors" :weather="check.weather" />
          </UiSection>
          <UiSection v-if="check && check.cameras.length > 1" title="Camera by camera">
            <PlaceAccuracy :key="check.key" :places="check.cameras" one="camera" />
          </UiSection>
          <UiSection v-if="check && check.spots.some((s) => s.cameras > 1)" title="Spot by spot">
            <PlaceAccuracy :key="check.key" :places="check.spots" one="spot" />
          </UiSection>
          <UiSection v-if="check" title="Forecasts it really gave">
            <p class="in" data-test="kept">{{ check.kept.text }}</p>
            <p v-if="check.kept.day" class="in">{{ check.kept.day }}</p>
            <WeeklyAccuracy v-if="check.issuedWeekly.length >= WEEKS_MIN" :key="check.key" :weeks="check.issuedWeekly" :changes="near" label="Forecasts it really gave, week by week" />
            <SaidSeen v-else-if="check.kept.calibration.length" :rows="check.kept.calibration" />
            <details v-if="check.issuedWeekly.length >= WEEKS_MIN && check.kept.calibration.length"><summary>By the chance it said</summary><SaidSeen :rows="check.kept.calibration" /></details>
            <p class="in sub">Each evening’s forecast for the next day is kept on your server and checked once a camera has watched that day.</p>
          </UiSection>
          <UiSection v-if="check && (check.days.length || check.details.length || check.presence)" title="More numbers">
            <details data-test="check-details">
              <summary>Chance for a day, and the technical numbers</summary>
              <p v-if="check.presence" class="in" data-test="check-presence">{{ check.presence.text }}</p>
              <p v-for="d in check.days" :key="d" class="in">{{ d }}</p>
              <dl class="in"><template v-for="[k, v] in check.details" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>
              <template v-if="check.presence?.calibration.length">
                <h3 class="in">Any on camera in the hour: said and happened</h3>
                <SaidSeen :rows="check.presence.calibration" />
              </template>
            </details>
          </UiSection>
        </template>
      </UiCols>
      <p v-if="cov" class="muted foot">Estimates from your own photos, not a promise. Check your state’s regulations.</p>
    </template>
  </AppPage>
</template>

<style scoped>
h3 {
  margin: 14px 0 6px;
  font-size: 14px;
}
.in {
  margin: 0;
  padding: 10px 14px;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
h3.in {
  padding: 14px 14px 6px;
  font-weight: 700;
}
.sub,
.cam-sub {
  font-size: 13px;
  color: var(--ch-sub);
}
.wait {
  padding: 40px;
  text-align: center;
}
.bad {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
  font-size: 14px;
}
.axis {
  position: relative;
  height: 1.5em;
  margin: 0 14px;
  font-size: 12px;
  color: var(--ch-sub);
}
.axis span {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
}
.axis .first {
  transform: none;
}
.axis .last {
  transform: translateX(-100%);
}
.log + .log,
.prop + .prop {
  border-top: 1px solid var(--ch-line);
}
summary:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
[tabindex='-1'] {
  outline: none;
}
.inner {
  margin: 12px 14px;
}
.drift {
  margin: 12px 14px 0;
  padding: 10px 12px;
  border-left: 4px solid var(--ch-star);
  background: var(--ch-soft);
  font-weight: 600;
}
.cam-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.cam-name {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.cam-name small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--ch-sub);
}
.state {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--ch-field);
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
}
.state.ok {
  border-color: var(--ch-brand-ink);
  color: var(--ch-brand-ink);
}
.state.wait {
  border-style: dashed;
}
.cam-sub {
  overflow-wrap: anywhere;
}
dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 6px 12px;
  margin: 0;
}
dt {
  color: var(--ch-sub);
}
dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
}
.prop {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
}
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 10px 14px;
  border-top: 1px solid var(--ch-line);
  font-size: 12px;
  color: var(--ch-sub);
}
.key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.key i {
  width: 14px;
  height: 12px;
}
.k-on {
  background: var(--ch-brand-ink);
}
.k-off {
  background: repeating-linear-gradient(135deg, var(--ch-card) 0 4px, var(--ch-sub) 4px 6px);
}
.k-no {
  background: var(--ch-soft-2);
  outline: 1px solid var(--ch-line);
}
.key .k-mark {
  width: 3px;
  background: var(--ch-ink);
}
.log {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
}
.log-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.del,
.more {
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}
.del {
  color: var(--ch-danger-ink);
}
.more {
  width: 100%;
  border-top: 1px solid var(--ch-line);
}
.pick {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px 0;
  font-size: 14px;
  font-weight: 600;
}
.pick select {
  flex: 1;
  min-width: 0;
  min-height: 44px;
}
.verdict {
  font-size: 16px;
  font-weight: 600;
}
.verdict.good {
  color: var(--ch-brand-ink);
}
table {
  width: calc(100% - 28px);
  margin: 0 14px;
  border-collapse: collapse;
  font-size: 13px;
}
th,
td {
  padding: 6px 0 6px 10px;
  border-bottom: 1px solid var(--ch-line);
  text-align: right;
  font-variant-numeric: tabular-nums;
}
th:first-child,
td:first-child {
  padding-left: 0;
  text-align: left;
}
th {
  color: var(--ch-sub);
  font-weight: 400;
}
.own td {
  font-weight: 700;
}
summary {
  min-height: 44px;
  padding: 12px 14px;
  box-sizing: border-box;
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-brand-ink);
  cursor: pointer;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
