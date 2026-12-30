<script setup lang="ts">
/**
 * Settings › Cameras & properties. Properties: the name, a note, the location every property needs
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
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import SameSpot from '../../components/SameSpot.vue';
import VisitForm from '../../components/VisitForm.vue';
import { useUnsaved } from '../../composables/unsaved';
import { EVENT_KINDS, explainError, localIso, type VisitKind } from '../../lib/forecastServer';
import { fmtClock, fmtDay } from '../../lib/serverPhotos';
import { VISIT_KINDS } from '../../lib/visitLog';
import { createLocationClient, type LocationUsed } from '../admin';
import { origin } from '../host';
import { createCamToolsClient, viewBody, viewOf, plural, type ViewChoice, type Views } from '../camtools';
import CopiesPanel from '../parts/CopiesPanel.vue';
import FacingCompass from '../parts/FacingCompass.vue';
import ThingsList from '../parts/ThingsList.vue';
import SettingRow from '../parts/SettingRow.vue';
import {
  addFeedTime, cameraPatch, CLOCKS, clockText, createPlacesClient, daysIn, DIRECTIONS, facingWords, feederLine, mdText, MONTHS, offsetChoices, parseMd, parseSpot, propertyPatch, propertyValue, RANGES, spinChoices, SPOT_HINT, spotText, toMd, usedBy, USUAL_RANGE, WIDTHS, withOwn,
  type Camera, type Feeder, type Property, type Trip,
} from '../places';

const api = createPlacesClient(origin());
const tools = createCamToolsClient(origin());
const views = ref<Views | null>(null);
const copies = ref<Record<string, { copies: number; deletable: boolean }>>({});
/** How many photos each camera has sent, and its newest: a camera that stopped shows at a glance. */
const seen = ref<Record<string, { photos: number; last: string }>>({});
function camSub(c: Camera): string {
  const s = seen.value[c.id];
  if (!s) return c.note || clockLabel(c.clock);
  return [s.photos ? `${plural(s.photos, 'photo')}, newest ${s.last ? day(s.last) : 'unknown'}` : 'No photos checked yet', c.note].filter(Boolean).join(' · ');
}
/** The camera whose Delete copies panel is open. */
const copying = ref('');
const things = ref<InstanceType<typeof ThingsList> | null>(null);
const props = ref<Property[] | null>(null);
/** What a property with no location of its own uses (the server's, or the camera spots); '' none, or not known. */
const used = ref<LocationUsed>('');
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
const cf = reactive({ name: '', note: '', clock: 'local', propertyId: null as number | null, spot: '', facing: null as number | null, fov: null as number | null, range: null as number | null, offset: 0, isDefault: false, view: 'auto' as ViewChoice, mates: [] as string[] });
const feeders = reactive(new Map<number, Feeder>());
const ff = reactive<Feeder & { adding: string }>({ enabled: false, since: '', times: [], seconds: null, adding: '' });
const locating = ref(false);

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const [p, c, t, u] = await Promise.all([api.properties(), api.cameras(), api.trips(), createLocationClient(origin()).used().catch((): LocationUsed => '')]);
    if (!open) return;
    props.value = p;
    used.value = u;
    cams.value = c;
    trips.value = t;
    // which cameras watch the same spot, and how many copies each has: quietly, the forms work without them
    void tools.views().then((v) => open && (views.value = v)).catch(() => {});
    void tools.status().then((s) => open && ((copies.value = s.copies), (seen.value = s.seen))).catch(() => {});
    // each property's feeder, quietly: a row shows "…" until it's here, and one that can't be read just stays so
    for (const x of p)
      void api
        .feeder(x.id)
        .then((f) => open && feeders.set(x.id, f))
        .catch(() => {});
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

/** The open form's boxes, to tell whether something in them would be lost. */
const visitForm = ref<{ dirty: () => boolean } | null>(null);
const boxes = () => JSON.stringify(editing.value === 'new' || editing.value.startsWith('p:') ? pf : editing.value.startsWith('c:') ? cf : editing.value.startsWith('f:') ? ff : '');
let opened = '';
/** Asked before another form, or another screen, takes the open form's place. */
const mayDrop = useUnsaved(() => (editing.value === 'trip' ? !!visitForm.value?.dirty() : !!editing.value && boxes() !== opened), close);

function close() {
  editing.value = '';
  deleting.value = null;
  problem.value = '';
}
function start(key: string) {
  if (saving.value) return;
  if (editing.value === key) return close();
  problem.value = '';
  note.value = '';
  editing.value = key;
  opened = boxes();
}

// ---------------------------------------------------------------- properties
async function editProperty(p: Property) {
  if (saving.value || !(await mayDrop())) return;
  const d = parseMd(p.rut.peak);
  Object.assign(pf, { name: p.name, note: p.note, spot: spotText(p.spot), month: d?.month ?? 0, day: d?.day ?? 0 });
  start(`p:${p.id}`);
}
async function newProperty() {
  if (saving.value || !(await mayDrop())) return;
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

function useMyLocation(camera = false) {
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
      // a camera: where you stand, to a few meters (it tells which cameras watch the same spot)
      if (camera) cf.spot = `${Math.round(g.coords.latitude * 1e5) / 1e5}, ${Math.round(g.coords.longitude * 1e5) / 1e5}`;
      else pf.spot = `${Math.round(g.coords.latitude * 100) / 100}, ${Math.round(g.coords.longitude * 100) / 100}`;
    },
    (e) => {
      locating.value = false;
      problem.value = e.code === 1 ? 'Location access was turned down. Paste the numbers instead, or allow location for this page.' : 'Couldn’t get your location. Paste the numbers instead.';
    },
    { enableHighAccuracy: camera, timeout: 15000, maximumAge: camera ? 0 : 600000 },
  );
}
const canLocate = typeof window !== 'undefined' && window.isSecureContext && !!navigator.geolocation;

async function saveProperty(p: Property) {
  if (saving.value) return;
  const r = propertyPatch(p, { name: pf.name, note: pf.note, spot: pf.spot, rut: pf.month && !pf.day ? '?' : rutPicked.value }, used.value);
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

/** The property whose Delete was tapped: asked once more, since it can't be undone. */
const deleting = ref<number | null>(null);
async function deleteProperty(p: Property) {
  deleting.value = null;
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
async function editCamera(c: Camera) {
  if (saving.value || !(await mayDrop())) return;
  Object.assign(cf, { name: c.name, note: c.note, clock: c.clock, propertyId: c.propertyId, spot: spotText(c.spot), facing: c.facing, fov: c.fov, range: c.range, offset: c.offset, isDefault: c.isDefault, ...viewOf(views.value, c.id) });
  start(`c:${c.id}`);
}
async function saveCamera(c: Camera) {
  if (saving.value) return;
  const r = cameraPatch(c, cf);
  if ('problem' in r) return void (problem.value = r.problem);
  const v = cams.value.length > 1 ? viewBody(views.value, c.id, cf, cams.value.map((x) => x.id)) : { body: null };
  if ('problem' in v) return void (problem.value = v.problem);
  if (!Object.keys(r.body).length && !v.body) return close();
  const key = `c:${c.id}`;
  saving.value = true;
  busyRow.add(key);
  try {
    const now = Object.keys(r.body).length ? await api.saveCamera(c.id, r.body) : c;
    // one camera is the default: the one before it stops being it
    if (now) cams.value = cams.value.map((x) => (x.id === c.id ? now : now.isDefault && x.isDefault ? { ...x, isDefault: false } : x));
    if (v.body) views.value = await tools.saveView(c.id, v.body);
    close();
    note.value = `Saved: ${now?.name ?? cf.name}.${'clock' in r.body || 'offset_hours' in r.body ? ' Its photo times are being worked out again.' : ''}`;
    if ('property_id' in r.body) void load(true);
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
    busyRow.delete(key);
  }
}

function closeCopies(changed: boolean) {
  copying.value = '';
  if (changed) void load(true);
}

// ---------------------------------------------------------------- feeder (one per property)
async function editFeeder(p: Property) {
  if (saving.value) return;
  const f = feeders.get(p.id);
  if (!f || !(await mayDrop())) return;
  Object.assign(ff, { enabled: f.enabled, since: f.since, times: [...f.times], seconds: f.seconds, adding: '' });
  start(`f:${p.id}`);
}
function addTime() {
  const r = addFeedTime(ff.times, ff.adding);
  if ('problem' in r) return void (problem.value = r.problem);
  problem.value = '';
  ff.times = r.times;
  ff.adding = '';
}
async function saveFeeder(p: Property) {
  if (saving.value) return;
  // a time still in the picker counts: nobody should lose it for not pressing Add
  if (ff.adding) {
    addTime();
    if (problem.value) return;
  }
  const key = `f:${p.id}`;
  saving.value = true;
  busyRow.add(key);
  try {
    feeders.set(p.id, await api.saveFeeder(p.id, { enabled: ff.enabled, since: ff.since, times: ff.times, seconds: ff.seconds }));
    close();
    note.value = 'Feeder saved.';
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
    busyRow.delete(key);
  }
}

// ---------------------------------------------------------------- trips to the cameras
const formProps = computed(() => (props.value ?? []).map((p) => ({ property_id: p.id, name: p.name })));
const formCams = computed(() => cams.value.filter((c) => c.propertyId !== null).map((c) => ({ camera: c.id, name: c.name, property_id: c.propertyId as number })));
const camName = (id: string | null) => cams.value.find((c) => c.id === id)?.name ?? '';
const day = (ts: string) => `${fmtDay(ts.slice(0, 10)).replace(/^[A-Z][a-z]{2}, /, '')}, ${fmtClock(ts)}`;
const tripWhere = (t: Trip) => (t.camera ? camName(t.camera) || t.camera : propName(t.propertyId) || 'Several cameras');
const tripWhat = (t: Trip) => [VISIT_KINDS.find((k) => k.value === t.kind)?.label, t.note].filter(Boolean).join(' · ');
const shownTrips = computed(() => trips.value.slice(0, 20));

async function addVisit() {
  if (await mayDrop()) start('trip');
}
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
      <UiCols>
        <UiSection title="Properties">
          <template v-for="p in props" :key="p.id">
          <UiRow :label="p.name" :sub="p.note || (p.cameras === 1 ? '1 camera' : `${p.cameras} cameras`)" :icon="p.spot || usedBy(p, used) ? 'map-marker-outline' : 'alert-outline'" :icon-color="p.spot || usedBy(p, used) ? undefined : 'var(--ch-accent)'" :data-test="`prop-${p.id}`" @click="editProperty(p)">
              <template #right>
                <span v-if="busyRow.has(`p:${p.id}`)" class="spin small" role="status" aria-label="Saving" />
              <span class="val" :class="{ warn: propertyValue(p, used).warn }">{{ propertyValue(p, used).text }}</span>
              </template>
            </UiRow>
            <form v-if="editing === `p:${p.id}`" class="form" :data-test="`prop-form-${p.id}`" @submit.prevent="saveProperty(p)">
              <label class="q"><span class="lab">Name</span><input v-model="pf.name" class="ch-input" maxlength="80" data-test="prop-name" /></label>
              <label class="q"><span class="lab">Note <span class="dim">(optional)</span></span><input v-model="pf.note" class="ch-input" maxlength="500" data-test="prop-note" /><span class="hint tight block">Your own notes only: don’t enter landowners’ names, addresses or other details about people.</span></label>
              <div class="q">
                <label class="lab" :for="`spot-${p.id}`">Location</label>
                <div class="line">
                  <input :id="`spot-${p.id}`" v-model="pf.spot" class="ch-input" inputmode="text" placeholder="33.30, -108.45" data-test="prop-spot" />
                  <UiButton v-if="canLocate" title="Use mine" kind="secondary" icon="crosshairs-gps" :loading="locating" type="button" data-test="prop-locate" @click="useMyLocation()" />
                </div>
                <p v-if="usedBy(p, used)" class="hint" data-test="prop-uses">It has no location of its own, so it uses {{ usedBy(p, used) === 'cameras' ? (p.from ? 'its cameras’ location' : 'the middle of your cameras’ spots') : 'the server’s location (Settings › Location & time)' }}. Somewhere else? Add its own here.</p>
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
              <div v-if="deleting === p.id" class="btns" role="group" :aria-label="`Delete ${p.name}?`" data-test="prop-delete-ask">
                <span>Delete {{ p.name }}? This can’t be undone.</span>
                <UiButton title="Delete it" kind="danger" type="button" data-test="prop-delete-yes" @click="deleteProperty(p)" />
                <UiButton title="Keep it" kind="ghost" type="button" data-test="prop-delete-no" @click="deleting = null" />
              </div>
              <div v-else class="btns">
                <UiButton title="Save" :loading="saving" data-test="prop-save" />
                <UiButton title="Cancel" kind="ghost" type="button" data-test="prop-cancel" @click="close" />
                <span class="grow" />
                <UiButton v-if="!p.keep" title="Delete" kind="ghost" icon="trash-can-outline" type="button" data-test="prop-delete" @click="deleting = p.id" />
              </div>
              <p v-if="p.keep" class="hint" data-test="prop-keep">Can’t be deleted: {{ p.keep }}</p>
            </form>
          </template>
          <form v-if="editing === 'new'" class="form" data-test="prop-new-form" @submit.prevent="addProperty">
            <label class="q"><span class="lab">Name</span><input v-model="pf.name" class="ch-input" maxlength="80" placeholder="River farm" data-test="prop-name" /></label>
            <div class="q">
              <label class="lab" for="spot-new">Location</label>
              <div class="line">
                <input id="spot-new" v-model="pf.spot" class="ch-input" placeholder="33.30, -108.45" data-test="prop-spot" />
                <UiButton v-if="canLocate" title="Use mine" kind="secondary" icon="crosshairs-gps" :loading="locating" type="button" data-test="prop-locate" @click="useMyLocation()" />
              </div>
              <p class="hint">{{ SPOT_HINT }} Sunrise, sunset, the weather and the typical rut date come from it.</p>
            </div>
            <p class="hint">A property is only your own label, note and location. Don’t enter landowners’ names, addresses or other details about people.</p>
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
            <UiRow :label="c.name" :sub="camSub(c)" icon="cctv" :data-test="`cam-${c.id}`" @click="editCamera(c)">
              <template #right>
                <span v-if="busyRow.has(`c:${c.id}`)" class="spin small" role="status" aria-label="Saving" />
                <span class="val">{{ c.isDefault ? 'Default' : '' }}{{ c.isDefault && propName(c.propertyId) ? ' · ' : '' }}{{ propName(c.propertyId) }}</span>
              </template>
            </UiRow>
            <div v-if="copies[c.id] && copying !== c.id && editing !== `c:${c.id}`" class="copyline" :data-test="`cam-copies-${c.id}`">
              <span>{{ plural(copies[c.id].copies, 'file is a copy', 'files are copies') }} of a photo counted already.</span>
              <UiButton v-if="copies[c.id].deletable" title="Delete copies…" kind="secondary" data-test="cam-copies-open" @click="copying = c.id" />
              <span v-else class="hint tight">The server can only read that storage, so it can’t delete them.</span>
            </div>
            <CopiesPanel v-if="copying === c.id" :camera="c.id" :name="c.name" :api="tools" @close="closeCopies" />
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
              <label class="q pair">
                <span class="pair-text"><span class="lab">Photo times wrong?</span><span class="hint tight block">If its clock was set wrong: a photo says 6:00 but it was 7:00, add 1 hour.</span></span>
                <select v-model="cf.offset" data-test="cam-offset">
                  <option v-for="o in offsetChoices(c.offset)" :key="o.value" :value="o.value">{{ o.label }}</option>
                </select>
              </label>
              <label class="ck" data-test="cam-default-row"><input v-model="cf.isDefault" type="checkbox" data-test="cam-default" /> <span><b>Default camera</b><br /><span class="hint tight">Use this camera for new uploads.</span></span></label>
              <div class="q">
                <label class="lab" :for="`cspot-${c.id}`">Where it is <span class="dim">(optional)</span></label>
                <div class="line">
                  <input :id="`cspot-${c.id}`" v-model="cf.spot" class="ch-input" placeholder="33.30, -108.45" data-test="cam-spot" />
                  <UiButton v-if="canLocate" title="Use mine" kind="secondary" icon="crosshairs-gps" :loading="locating" type="button" data-test="cam-locate" @click="useMyLocation(true)" />
                </div>
                <p class="hint">Paste “latitude, longitude” from a maps app, or stand at the camera and tap Use mine. It stays on your server.</p>
              </div>
              <div class="facing">
                <FacingCompass :facing="cf.facing" :fov="cf.fov" />
                <div class="facing-picks">
                  <label class="q stack">
                    <span class="lab">It faces</span>
                    <select v-model="cf.facing" data-test="cam-facing">
                      <option :value="null">Not set</option>
                      <option v-for="d in withOwn(DIRECTIONS, c.facing)" :key="d.value" :value="d.value">{{ d.label }}</option>
                    </select>
                  </label>
                  <label class="q stack">
                    <span class="lab">How wide it sees</span>
                    <select v-model="cf.fov" data-test="cam-fov">
                      <option :value="null">Not set</option>
                      <option v-for="w in withOwn(WIDTHS, c.fov)" :key="w.value" :value="w.value">{{ w.label }}</option>
                    </select>
                  </label>
                  <label class="q stack">
                    <span class="lab">How far it sees</span>
                    <select v-model="cf.range" data-test="cam-range">
                      <option :value="null">Usual ({{ USUAL_RANGE }} m)</option>
                      <option v-for="r in withOwn(RANGES, c.range, (m) => `${m} m`)" :key="r.value" :value="r.value">{{ r.label }}</option>
                    </select>
                  </label>
                </div>
              </div>
              <SameSpot v-if="cams.length > 1" v-model:view="cf.view" v-model:mates="cf.mates" :name="c.id" :others="cams.filter((x) => x.id !== c.id).map((x) => ({ id: x.id, name: x.name, sub: (props?.length ?? 0) > 1 && x.propertyId !== c.propertyId ? propName(x.propertyId) : '' }))" />
              <p class="hint" data-test="cam-facing-words">{{ facingWords(cf.facing, cf.fov) }}. All three are optional. Most trail cameras see about 40 to 60 degrees wide.</p>
              <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
              <div class="btns">
                <UiButton title="Save" :loading="saving" data-test="cam-save" />
                <UiButton title="Cancel" kind="ghost" type="button" @click="close" />
              </div>
            </form>
          </template>
          <p v-if="!cams.length" class="none" data-test="cams-none">No cameras yet. They show up here when their first photos arrive.</p>
        </UiSection>
        <template #more>
          <UiSection title="Trips to your cameras">
            <div v-if="editing === 'trip'" class="form" data-test="trip-form">
              <VisitForm ref="visitForm" :properties="formProps" :cameras="formCams" picked="all" :saving="saving" taken-down events :listed="EVENT_KINDS" @save="saveTrip" @cancel="close" />
              <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
            </div>
            <UiRow v-else label="I was at a camera" sub="Pulled a card, filled a feeder, took a camera down, found one stopped" icon="plus" data-test="trip-add" @click="addVisit" />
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

          <UiSection title="Feeder">
            <template v-for="p in props" :key="p.id">
              <UiRow :label="props.length > 1 ? p.name : 'Automatic feeder'" :sub="feeders.get(p.id)?.enabled && feeders.get(p.id)?.since ? `Since ${feeders.get(p.id)?.since}` : undefined" icon="history" :data-test="`feeder-${p.id}`" @click="editFeeder(p)">
                <template #right>
                  <span v-if="busyRow.has(`f:${p.id}`)" class="spin small" role="status" aria-label="Saving" />
                  <span class="val">{{ feeders.has(p.id) ? feederLine(feeders.get(p.id)) : '…' }}</span>
                </template>
              </UiRow>
              <form v-if="editing === `f:${p.id}`" class="form" :data-test="`feeder-form-${p.id}`" @submit.prevent="saveFeeder(p)">
                <SettingRow label="Automatic feeder in use" sub="Its drop times show in the Season log, on each day of the calendar." tappable class="flush" data-test="feeder-on" @tap="ff.enabled = !ff.enabled">
                  <UiSwitch :model-value="ff.enabled" label="Automatic feeder in use" @update:model-value="(on) => (ff.enabled = on)" />
                </SettingRow>
                <template v-if="ff.enabled">
                  <label class="q pair">
                    <span class="lab pair-text">In use since <span class="dim">(optional)</span></span>
                    <input v-model="ff.since" type="date" class="ch-input date" data-test="feeder-since" />
                  </label>
                  <div class="q">
                    <span class="lab">When it feeds</span>
                    <div v-if="ff.times.length" class="chips" data-test="feeder-times">
                      <button v-for="t in ff.times" :key="t" type="button" class="chip" :aria-label="`Remove ${clockText(t)}`" @click="ff.times = ff.times.filter((x) => x !== t)">{{ clockText(t) }} <span aria-hidden="true">✕</span></button>
                    </div>
                    <div class="line">
                      <input v-model="ff.adding" type="time" class="ch-input" aria-label="New feeding time" data-test="feeder-time" />
                      <UiButton title="Add" kind="secondary" icon="plus" type="button" data-test="feeder-add" @click="addTime" />
                    </div>
                  </div>
                  <label class="q pair">
                    <span class="lab pair-text">How long it spins</span>
                    <select v-model="ff.seconds" data-test="feeder-seconds">
                      <option :value="null">Not set</option>
                      <option v-for="s in spinChoices(feeders.get(p.id)?.seconds ?? null)" :key="s.value" :value="s.value">{{ s.label }}</option>
                    </select>
                  </label>
                </template>
                <p class="hint">Record keeping only: check your state’s baiting rules.</p>
                <p v-if="problem" class="err in" role="alert" data-test="form-problem">{{ problem }}</p>
                <div class="btns">
                  <UiButton title="Save" :loading="saving" data-test="feeder-save" />
                  <UiButton title="Cancel" kind="ghost" type="button" @click="close" />
                </div>
              </form>
            </template>
          </UiSection>

          <UiSection v-if="views?.lines.length" title="Cameras that count as one">
            <p v-for="l in views.lines" :key="l" class="none" data-test="views-line">{{ l }}.</p>
          </UiSection>

          <ThingsList ref="things" :api="tools" />
        </template>
      </UiCols>

    </template>
  </AppPage>
</template>

<style scoped>
.ck {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-top: 12px;
  font-size: 14px;
}
.ck input {
  flex: none;
  margin-top: 3px;
}
.copyline {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 14px 12px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 13px;
}
.facing {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}
.facing-picks {
  flex: 1;
  min-width: 0;
}
.facing-picks .q:first-child {
  margin-top: 0;
}
.stack {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.facing-picks select {
  width: 100%;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 6px 0 10px;
}
.chip {
  padding: 6px 10px;
  border: 1px solid var(--ch-line);
  border-radius: 16px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 14px;
}
.date {
  width: auto;
}
.flush {
  padding-left: 0;
  padding-right: 0;
}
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
  border: 1px solid var(--ch-field);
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
  color: var(--ch-brand-ink);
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
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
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
