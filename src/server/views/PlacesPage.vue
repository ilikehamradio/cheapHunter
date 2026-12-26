<script setup lang="ts">
/**
 * Settings › Cameras & properties, in the new pages. Properties: the name, a note, the location every property needs
 * (pasted "lat, lon" or this device's own location) and the rut date (a month and a day picked from lists, or the
 * typical date for where it is). Cameras: name, note, which property, how its clock runs. Trips to the cameras: the
 * app's own "I was at a camera" form, and the list with Delete. One form is open at a time, each with one Save; a
 * row shows a small spinner while it saves and nothing blocks the screen.
 */
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiSection from '../../components/ui/UiSection.vue';
import VisitForm from '../../components/VisitForm.vue';
import { explainError, localIso, type VisitKind } from '../../lib/forecastServer';
import { fmtClock, fmtDay } from '../../lib/serverPhotos';
import { VISIT_KINDS } from '../../lib/visitLog';
import { origin } from '../host';
import {
  cameraPatch, CLOCKS, createPlacesClient, daysIn, mdText, MONTHS, parseMd, parseSpot, propertyPatch, propertyValue, SPOT_HINT, spotText, toMd,
  type Camera, type Property, type Trip,
} from '../places';

const api = createPlacesClient(origin());
const props = ref<Property[] | null>(null);
const cams = ref<Camera[]>([]);
const trips = ref<Trip[]>([]);
const loading = ref(false);
const error = ref('');
const note = ref('');
let open = false;

/** The one open form: 'p:3', 'c:CAM1', 'new' or 'trip'. */
const editing = ref('');
const saving = ref(false);
const busyRow = reactive(new Set<string>());
const problem = ref('');
const pf = reactive({ name: '', note: '', spot: '', month: 0, day: 0 });
const cf = reactive({ name: '', note: '', clock: 'local', propertyId: null as number | null });
const locating = ref(false);

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const [p, c, t] = await Promise.all([api.properties(), api.cameras(), api.trips()]);
    if (!open) return;
    props.value = p;
    cams.value = c;
    trips.value = t;
    if (!quiet) error.value = '';
  } catch (e) {
    if (!quiet) error.value = explainError(e);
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
});

function close() {
  editing.value = '';
  problem.value = '';
}
function start(key: string) {
  if (saving.value) return;
  if (editing.value === key) return close();
  problem.value = '';
  note.value = '';
  editing.value = key;
}

// ---------------------------------------------------------------- properties
function editProperty(p: Property) {
  const d = parseMd(p.rut.peak);
  Object.assign(pf, { name: p.name, note: p.note, spot: spotText(p.spot), month: d?.month ?? 0, day: d?.day ?? 0 });
  start(`p:${p.id}`);
}
function newProperty() {
  Object.assign(pf, { name: '', note: '', spot: '', month: 0, day: 0 });
  start('new');
}
function pickMonth(m: number) {
  pf.month = m;
  pf.day = m ? Math.min(pf.day || 1, daysIn(m)) : 0;
}
const rutPicked = computed(() => (pf.month && pf.day ? toMd(pf.month, pf.day) : ''));
/** Where the picked date comes from, in the server's words when it is still the saved one. */
function rutWords(p: Property): string {
  const md = rutPicked.value;
  if (!md) return p.rut.fallback ? `None: the forecast uses ${mdText(p.rut.fallback)}, set for the whole server` : 'None yet';
  if (md === p.rut.peak && p.rut.label) return p.rut.label.replace(/^./, (c) => c.toUpperCase());
  return md === p.rut.typical ? 'The typical date for where it is' : 'Your own date';
}
function typical(p: Property) {
  const d = parseMd(p.rut.typical);
  if (d) Object.assign(pf, d);
}

function useMyLocation() {
  if (locating.value) return;
  if (!navigator.geolocation) {
    problem.value = 'This browser can’t give its location. Paste the numbers instead.';
    return;
  }
  locating.value = true;
  problem.value = '';
  navigator.geolocation.getCurrentPosition(
    (g) => {
      locating.value = false;
      // rounded to about a kilometer: enough for sun times, weather and the rut date
      pf.spot = `${Math.round(g.coords.latitude * 100) / 100}, ${Math.round(g.coords.longitude * 100) / 100}`;
    },
    (e) => {
      locating.value = false;
      problem.value = e.code === 1 ? 'Location access was turned down. Paste the numbers instead, or allow location for this page.' : 'Couldn’t get your location. Paste the numbers instead.';
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
  );
}
const canLocate = typeof window !== 'undefined' && window.isSecureContext && !!navigator.geolocation;

async function saveProperty(p: Property) {
  if (saving.value) return;
  const r = propertyPatch(p, { name: pf.name, note: pf.note, spot: pf.spot, rut: pf.month && !pf.day ? '?' : rutPicked.value });
  if ('problem' in r) return void (problem.value = r.problem);
  if (!Object.keys(r.body).length) return close();
  const key = `p:${p.id}`;
  saving.value = true;
  busyRow.add(key);
  try {
    const now = await api.saveProperty(p.id, r.body);
    props.value = (props.value ?? []).map((x) => (x.id === p.id ? { ...now, cameras: now.cameras || x.cameras } : x));
    close();
    note.value = `Saved: ${now.name}. The forecast updates shortly.`;
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
    busyRow.delete(key);
  }
}

async function addProperty() {
  if (saving.value) return;
  const name = pf.name.trim();
  if (!name) return void (problem.value = 'Give the property a name.');
  const s = parseSpot(pf.spot);
  if ('empty' in s) return void (problem.value = 'Add the location: sunrise, sunset, the weather and the rut date come from it.');
  if ('problem' in s) return void (problem.value = s.problem);
  saving.value = true;
  try {
    const p = await api.addProperty(name, s.spot);
    props.value = [...(props.value ?? []), p];
    close();
    note.value = `Added: ${p.name}.`;
  } catch (e) {
    problem.value = `Not added. ${explainError(e)}`;
  } finally {
    saving.value = false;
  }
}

async function deleteProperty(p: Property) {
  if (saving.value || p.keep) return;
  const list = props.value ?? [], at = list.indexOf(p);
  props.value = list.filter((x) => x.id !== p.id);
  close();
  try {
    await api.deleteProperty(p.id);
    note.value = `Deleted: ${p.name}.`;
    void load(true);
  } catch (e) {
    const back = [...(props.value ?? [])];
    back.splice(Math.max(at, 0), 0, p);
    props.value = back;
    error.value = `${p.name} wasn’t deleted. ${explainError(e)}`;
  }
}

// ---------------------------------------------------------------- cameras
const propName = (id: number | null) => props.value?.find((p) => p.id === id)?.name ?? '';
const clockLabel = (c: string) => CLOCKS.find((k) => k.value === c)?.label ?? '';
function editCamera(c: Camera) {
  Object.assign(cf, { name: c.name, note: c.note, clock: c.clock, propertyId: c.propertyId });
  start(`c:${c.id}`);
}
async function saveCamera(c: Camera) {
  if (saving.value) return;
  const r = cameraPatch(c, cf);
  if ('problem' in r) return void (problem.value = r.problem);
  if (!Object.keys(r.body).length) return close();
  const key = `c:${c.id}`;
  saving.value = true;
  busyRow.add(key);
  try {
    const now = await api.saveCamera(c.id, r.body);
    if (now) cams.value = cams.value.map((x) => (x.id === c.id ? now : x));
    close();
    note.value = `Saved: ${now?.name ?? cf.name}.${'clock' in r.body ? ' Its photo times are being worked out again.' : ''}`;
    if ('property_id' in r.body) void load(true);
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
    busyRow.delete(key);
  }
}
const usualPage = () => location.assign('/#settings/cameras');

// ---------------------------------------------------------------- trips to the cameras
const formProps = computed(() => (props.value ?? []).map((p) => ({ property_id: p.id, name: p.name })));
const formCams = computed(() => cams.value.filter((c) => c.propertyId !== null).map((c) => ({ camera: c.id, name: c.name, property_id: c.propertyId as number })));
const camName = (id: string | null) => cams.value.find((c) => c.id === id)?.name ?? '';
const day = (ts: string) => `${fmtDay(ts.slice(0, 10)).replace(/^[A-Z][a-z]{2}, /, '')}, ${fmtClock(ts)}`;
const tripWhere = (t: Trip) => (t.camera ? camName(t.camera) || t.camera : propName(t.propertyId) || 'Several cameras');
const tripWhat = (t: Trip) => [VISIT_KINDS.find((k) => k.value === t.kind)?.label, t.note].filter(Boolean).join(' · ');
const shownTrips = computed(() => trips.value.slice(0, 20));

async function saveTrip(v: { ts: Date; note: string; propertyId?: number; camera?: string; kind: VisitKind }) {
  if (saving.value) return;
  saving.value = true;
  try {
    await api.addTrip({ ts: localIso(v.ts), note: v.note, propertyId: v.propertyId, camera: v.camera, kind: v.kind });
    close();
    note.value = 'Saved. The forecast updates shortly.';
    trips.value = await api.trips();
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
  }
}
async function deleteTrip(t: Trip) {
  const at = trips.value.indexOf(t);
  trips.value = trips.value.filter((x) => x.id !== t.id);
  try {
    await api.deleteTrip(t.id);
  } catch (e) {
    const back = [...trips.value];
    back.splice(Math.max(at, 0), 0, t);
    trips.value = back;
    error.value = `That trip wasn’t deleted. ${explainError(e)}`;
  }
}
</script>

<template>
  <AppPage title="Cameras & properties">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="places-error">{{ error }}</p>
    <p v-if="note" class="ok" role="status" data-test="places-note">{{ note }}</p>
    <template v-if="props">
      <UiSection title="Properties">
        <template v-for="p in props" :key="p.id">
          <UiRow :label="p.name" :sub="p.note || (p.cameras === 1 ? '1 camera' : `${p.cameras} cameras`)" :icon="p.spot ? 'map-marker-outline' : 'alert-outline'" :icon-color="p.spot ? undefined : 'var(--ch-accent)'" :data-test="`prop-${p.id}`" @click="editProperty(p)">
            <template #right>
              <span v-if="busyRow.has(`p:${p.id}`)" class="spin small" role="status" aria-label="Saving" />
              <span class="val" :class="{ warn: propertyValue(p).warn }">{{ propertyValue(p).text }}</span>
            </template>
          </UiRow>
          <form v-if="editing === `p:${p.id}`" class="form" :data-test="`prop-form-${p.id}`" @submit.prevent="saveProperty(p)">
            <label class="q"><span class="lab">Name</span><input v-model="pf.name" class="ch-input" maxlength="80" data-test="prop-name" /></label>
            <label class="q"><span class="lab">Note <span class="dim">(optional)</span></span><input v-model="pf.note" class="ch-input" maxlength="500" data-test="prop-note" /></label>
            <div class="q">
              <label class="lab" :for="`spot-${p.id}`">Location</label>
              <div class="line">
                <input :id="`spot-${p.id}`" v-model="pf.spot" class="ch-input" inputmode="text" placeholder="36.07, -84.87" data-test="prop-spot" />
                <UiButton v-if="canLocate" title="Use mine" kind="secondary" icon="crosshairs-gps" :loading="locating" type="button" data-test="prop-locate" @click="useMyLocation" />
              </div>
              <p class="hint">{{ SPOT_HINT }}</p>
            </div>
            <div class="q">
              <div class="pair">
                <div class="pair-text">
                  <div class="lab">Rut peak</div>
                  <div class="hint tight" data-test="prop-rut-words">{{ rutWords(p) }}</div>
                </div>
                <div class="md">
                  <select aria-label="Month of the rut peak" :value="pf.month" data-test="prop-rut-month" @change="pickMonth(Number(($event.target as HTMLSelectElement).value))">
                    <option :value="0">None</option>
                    <option v-for="(m, i) in MONTHS" :key="m" :value="i + 1">{{ m.slice(0, 3) }}</option>
                  </select>
                  <select aria-label="Day of the rut peak" :value="pf.day" :disabled="!pf.month" data-test="prop-rut-day" @change="pf.day = Number(($event.target as HTMLSelectElement).value)">
                    <option v-if="!pf.month" :value="0">Day</option>
                    <option v-for="d in daysIn(pf.month)" :key="d" :value="d">{{ d }}</option>
                  </select>
                </div>
              </div>
              <p v-if="p.rut.advice" class="hint">{{ p.rut.advice }}</p>
              <button v-if="p.rut.typical && rutPicked !== p.rut.typical" class="link" type="button" data-test="prop-rut-typical" @click="typical(p)">Use the typical date ({{ mdText(p.rut.typical) }})</button>
              <p class="hint">The rut date is an estimate. Check your state’s regulations for season dates.</p>
            </div>
            <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
            <div class="btns">
              <UiButton title="Save" :loading="saving" data-test="prop-save" />
              <UiButton title="Cancel" kind="ghost" type="button" data-test="prop-cancel" @click="close" />
              <span class="grow" />
              <UiButton v-if="!p.keep" title="Delete" kind="ghost" icon="trash-can-outline" type="button" data-test="prop-delete" @click="deleteProperty(p)" />
            </div>
            <p v-if="p.keep" class="hint" data-test="prop-keep">Can’t be deleted: {{ p.keep }}</p>
          </form>
        </template>
        <form v-if="editing === 'new'" class="form" data-test="prop-new-form" @submit.prevent="addProperty">
          <label class="q"><span class="lab">Name</span><input v-model="pf.name" class="ch-input" maxlength="80" placeholder="River farm" data-test="prop-name" /></label>
          <div class="q">
            <label class="lab" for="spot-new">Location</label>
            <div class="line">
              <input id="spot-new" v-model="pf.spot" class="ch-input" placeholder="36.07, -84.87" data-test="prop-spot" />
              <UiButton v-if="canLocate" title="Use mine" kind="secondary" icon="crosshairs-gps" :loading="locating" type="button" data-test="prop-locate" @click="useMyLocation" />
            </div>
            <p class="hint">{{ SPOT_HINT }} Sunrise, sunset, the weather and the typical rut date come from it.</p>
          </div>
          <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
          <div class="btns">
            <UiButton title="Add" :loading="saving" data-test="prop-add-save" />
            <UiButton title="Cancel" kind="ghost" type="button" @click="close" />
          </div>
        </form>
        <UiRow v-else label="Add a property" icon="plus" data-test="prop-add" @click="newProperty" />
      </UiSection>

      <UiSection title="Cameras">
        <template v-for="c in cams" :key="c.id">
          <UiRow :label="c.name" :sub="c.note || clockLabel(c.clock)" icon="cctv" :data-test="`cam-${c.id}`" @click="editCamera(c)">
            <template #right>
              <span v-if="busyRow.has(`c:${c.id}`)" class="spin small" role="status" aria-label="Saving" />
              <span class="val">{{ propName(c.propertyId) }}</span>
            </template>
          </UiRow>
          <form v-if="editing === `c:${c.id}`" class="form" :data-test="`cam-form-${c.id}`" @submit.prevent="saveCamera(c)">
            <label class="q"><span class="lab">Name</span><input v-model="cf.name" class="ch-input" maxlength="80" data-test="cam-name" /></label>
            <label class="q"><span class="lab">Note <span class="dim">(optional)</span></span><input v-model="cf.note" class="ch-input" maxlength="500" data-test="cam-note" /></label>
            <label v-if="props.length > 1" class="q pair">
              <span class="lab pair-text">Property</span>
              <select v-model.number="cf.propertyId" data-test="cam-property">
                <option v-for="p in props" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </label>
            <label class="q pair">
              <span class="pair-text"><span class="lab">Its clock</span><span class="hint tight block">Most cameras follow daylight saving.</span></span>
              <select v-model="cf.clock" data-test="cam-clock">
                <option v-for="k in CLOCKS" :key="k.value" :value="k.value">{{ k.label }}</option>
              </select>
            </label>
            <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
            <div class="btns">
              <UiButton title="Save" :loading="saving" data-test="cam-save" />
              <UiButton title="Cancel" kind="ghost" type="button" @click="close" />
            </div>
          </form>
        </template>
        <p v-if="!cams.length" class="none" data-test="cams-none">No cameras yet. They show up here when their first photos arrive.</p>
      </UiSection>

      <UiSection title="Trips to your cameras">
        <div v-if="editing === 'trip'" class="form" data-test="trip-form">
          <VisitForm :properties="formProps" :cameras="formCams" picked="all" :saving="saving" taken-down @save="saveTrip" @cancel="close" />
          <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
        </div>
        <UiRow v-else label="I was at a camera" sub="Pulled a card, filled a feeder, took a camera down" icon="plus" data-test="trip-add" @click="start('trip')" />
        <div v-for="t in shownTrips" :key="t.id" class="trip" :data-test="`trip-${t.id}`">
          <div class="trip-body">
            <div class="trip-top">{{ tripWhere(t) }}</div>
            <div class="trip-sub">{{ tripWhat(t) || 'A trip' }}</div>
          </div>
          <div class="val">{{ day(t.ts) }}</div>
          <button class="rm" type="button" :aria-label="`Delete the trip on ${day(t.ts)}`" :data-test="`trip-delete-${t.id}`" @click="deleteTrip(t)">Delete</button>
        </div>
        <p v-if="trips.length > shownTrips.length" class="none">Showing the newest 20 of {{ trips.length }}.</p>
      </UiSection>

      <UiSection title="More">
        <UiRow label="Where a camera is and which way it faces" sub="Opens the server’s usual page. You stay signed in." icon="compass-outline" data-test="places-facing" @click="usualPage" />
        <UiRow label="Feeder" sub="Opens the server’s usual page" icon="history" data-test="places-feeder" @click="usualPage" />
      </UiSection>
    </template>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.err.in {
  margin: 10px 0 0;
}
.ok {
  margin: 12px 20px 0;
  font-size: 14px;
}
.val {
  flex: none;
  max-width: 45%;
  font-size: 14px;
  color: var(--ch-sub);
  text-align: right;
}
.val.warn {
  color: var(--ch-accent);
  font-weight: 600;
}
.form {
  padding: 4px 14px 14px;
  border-bottom: 1px solid var(--ch-line);
  background: var(--ch-soft);
}
.q {
  display: block;
  margin-top: 12px;
}
.lab {
  display: block;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
}
.dim {
  font-weight: 400;
  color: var(--ch-sub);
}
.line {
  display: flex;
  gap: 10px;
  align-items: center;
}
.line .ch-input {
  flex: 1;
  min-width: 0;
}
.line .ui-btn {
  flex: none;
}
.hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.tight {
  margin: 0;
}
.block {
  display: block;
}
.pair {
  display: flex;
  align-items: center;
  gap: 12px;
}
.pair-text {
  flex: 1;
  min-width: 0;
}
.pair .lab {
  margin-bottom: 2px;
}
.md {
  flex: none;
  display: flex;
  gap: 8px;
}
select {
  max-width: 52vw;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
}
.link {
  margin: 10px 0 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ch-brand);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  text-decoration: underline;
}
.btns {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
}
.grow {
  flex: 1;
}
.none {
  color: var(--ch-sub);
  margin: 0;
  padding: 14px;
  font-size: 14px;
}
.trip {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.trip-body {
  flex: 1;
  min-width: 0;
}
.trip-top {
  font-size: 15px;
  overflow-wrap: anywhere;
}
.trip-sub {
  font-size: 12px;
  color: var(--ch-sub);
  margin-top: 2px;
}
.rm {
  flex: none;
  border: 0;
  border-radius: 10px;
  padding: 8px 12px;
  background: var(--ch-control);
  color: var(--ch-danger);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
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
.spin.small {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
