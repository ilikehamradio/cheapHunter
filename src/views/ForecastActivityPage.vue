<script setup lang="ts">
/**
 * "Activity charts" (the owner only): how often the animal picked was photographed by hour of the day, week by week and day by day,
 * out of the hours a camera really watched, with what changed at the cameras marked. One screen for the phone app and the
 * server's own pages.
 */
import { IonRefresher, IonRefresherContent, onIonViewWillEnter } from '@ionic/vue';
import { computed, reactive, ref, shallowRef } from 'vue';
import { useRoute } from 'vue-router';
import ActivityBars from '../components/ActivityBars.vue';
import ChartNumbers from '../components/ChartNumbers.vue';
import HourHeatmap from '../components/HourHeatmap.vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiCols from '../components/ui/UiCols.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiSection from '../components/ui/UiSection.vue';
import { useNav } from '../composables/nav';
import { activityOf, type Activity, type ChartBar, type Option } from '../lib/activityStats';
import { noun } from '../lib/deerTimes';
import { adminRequest, camerasIn, explainError, forecastServer, getProperties, loadPairing, type ServerProperty } from '../lib/forecastServer';
import { hourSpan } from '../lib/hourly';
import { getJson, HttpError } from '../lib/platform/http';

const { push } = useNav();
const admin = computed(() => forecastServer.pairing?.role === 'admin');
const data = shallowRef<Activity | null>(null);
const properties = shallowRef<ServerProperty[]>([]);
const loading = ref(false);
const error = ref('');
const old = ref(false);
const notice = ref('');
/** place: '' = all of them, "c:<camera>", "s:<site>" */
const NONE = { animal: 'deer_all', property: '', place: '' };
const pick = reactive({ ...NONE });
/** Every animal, camera and site seen so far: an answer for one camera may name only that one. */
const animals = ref<Option[]>([]);
const cameras = reactive(new Map<string, Option>());
const spots = reactive(new Map<string, Option & { cameras: string[] }>());
/** The choice the numbers on screen are for. */
const shownPick = ref('');
const pickKey = () => JSON.stringify(pick);
let shownFor = '', askedFor = '';

let run = 0;
async function load() {
  if (!admin.value) return;
  const mine = ++run, key = pickKey();
  loading.value = true;
  try {
    const q = new URLSearchParams({ animal: pick.animal });
    if (pick.property) q.set('property', pick.property);
    if (pick.place) q.set(pick.place.startsWith('s:') ? 'spot' : 'camera', pick.place.slice(2));
    const { url, headers } = await adminRequest(`/activity?${q}`);
    const [raw, props] = await Promise.all([getJson(url, { headers, timeoutMs: 45000 }), properties.value.length ? properties.value : getProperties().catch(() => null)]);
    if (mine !== run) return;
    const next = activityOf(raw);
    if (!next) throw new Error('The server sent something this screen can’t show.');
    properties.value = props ?? [];
    for (const c of camerasIn(props)) cameras.set(c.camera, { key: c.camera, name: c.name, propertyId: c.property_id });
    for (const c of next.cameras) if (!cameras.has(c.key)) cameras.set(c.key, { key: c.key, name: c.name });
    for (const s of next.spotOptions) spots.set(s.key, s);
    animals.value = next.animals.length > 1 ? next.animals : [...next.animals, ...animals.value.filter((a) => a.key !== next.animal)];
    // the server's own choice, when it doesn't know the animal asked for
    pick.animal = next.animal;
    data.value = next;
    shownPick.value = pickKey();
    error.value = '';
    old.value = false;
  } catch (e) {
    if (mine !== run) return;
    const missing = e instanceof HttpError && e.status === 404;
    if (missing && (pick.property || pick.place)) {
      // a camera or property that's gone (or an older server: then this asks once more and says so)
      Object.assign(pick, { property: '', place: '' });
      await load();
      if (!old.value && !error.value) notice.value = 'That place isn’t on your server any more. This is everything.';
      return;
    }
    if (missing && pick.animal !== 'deer_all') {
      // an animal that's gone (every photo of it was relabeled); any deer is always there
      pick.animal = 'deer_all';
      await load();
      if (!old.value && !error.value) notice.value = 'That animal isn’t on your server any more. This is any deer.';
      return;
    }
    old.value = missing;
    error.value = missing ? '' : explainError(e);
    // never another choice's numbers under this one's name
    if (key !== shownPick.value) data.value = null;
  } finally {
    if (mine === run) loading.value = false;
  }
}
const route = (() => {
  try {
    return useRoute();
  } catch {
    return undefined;
  }
})();
onIonViewWillEnter(async () => {
  if (!forecastServer.loaded) await loadPairing();
  const who = `${forecastServer.pairing?.url} ${forecastServer.pairing?.token}`;
  if (who !== shownFor) {
    shownFor = who;
    askedFor = '';
    data.value = null;
    properties.value = animals.value = [];
    cameras.clear();
    spots.clear();
    Object.assign(pick, NONE);
    shownPick.value = error.value = notice.value = '';
    old.value = false;
  }
  // opened for what the forecast shows: once for each link opened
  const q = route?.query ?? {}, text = (v: unknown) => (typeof v === 'string' ? v : '');
  const asked = [q.animal, q.property, q.camera].map(text).join('|');
  if (asked !== '||' && asked !== askedFor) Object.assign(pick, { animal: text(q.animal) || NONE.animal, property: /^\d+$/.test(text(q.property)) ? text(q.property) : '', place: text(q.camera) ? `c:${text(q.camera)}` : '' });
  askedFor = asked;
  await load();
});
async function refresh(ev: CustomEvent) {
  await load();
  (ev.target as unknown as { complete?: () => void } | null)?.complete?.();
}

const inProperty = (id: number | null | undefined) => !pick.property || id === undefined || String(id) === pick.property;
const cameraOptions = computed(() => {
  const list = [...cameras.values()].filter((c) => inProperty(c.propertyId)), names = list.map((c) => c.name);
  // two cameras with one name: which is which
  return list.map((c) => ({ ...c, name: names.filter((n) => n === c.name).length > 1 ? `${c.name} (${c.key})` : c.name }));
});
const spotOptions = computed(() => [...spots.values()].filter((s) => s.cameras.some((c) => inProperty(cameras.get(c)?.propertyId))));
/** A camera from a link the lists don't have (yet): still named, so the box is never blank. */
const placeMissing = computed(() => !!pick.place && !cameraOptions.value.some((c) => `c:${c.key}` === pick.place) && !spotOptions.value.some((s) => `s:${s.key}` === pick.place));
function change(what: keyof typeof NONE, v: string) {
  if (pick[what] === v) return;
  pick[what] = v;
  if (what === 'property' && placeMissing.value) pick.place = '';
  notice.value = '';
  void load();
}
function everything() {
  Object.assign(pick, { property: '', place: '' });
  notice.value = '';
  void load();
}
const filtered = computed(() => !!pick.property || !!pick.place);

const who = computed(() => noun(data.value?.name));
const table = (bars: ChartBar[], newestFirst = false) => {
  const list = bars.map((b) => ({ key: b.key, cells: [b.label, ...b.cells, ...(b.changes ? [b.changes.join(' ')] : [])] }));
  return newestFirst ? list.reverse() : list;
};
const HOURS = Array.from({ length: 24 }, (_, h) => hourSpan(h));
const heatTable = computed(() => (data.value?.heat ?? []).map((w) => ({ key: w.start, cells: [w.label.replace('Week of ', ''), ...w.cells.map((c) => c.text)] })));
const allChanges = ref(false), allCams = ref(false), allSpots = ref(false);
const FEW = 8;
const groups = computed(() => (data.value ? [
  { id: 'cameras', title: 'Each camera', head: 'Camera', rows: data.value.cameras, all: allCams },
  { id: 'spots', title: 'Cameras watching the same spot', head: 'Site', rows: data.value.spots, all: allSpots },
].filter((g) => g.rows.length) : []));
</script>

<template>
  <AppPage title="Activity charts">
    <ion-refresher v-if="admin" slot="fixed" @ion-refresh="refresh"><ion-refresher-content /></ion-refresher>
    <UiEmpty v-if="forecastServer.loaded && !admin" icon="chart-bar" title="Only the owner sees this" body="This screen needs the admin access key." data-test="activity-owner-only">
      <UiButton title="Back to the forecast" @click="push('/forecast')" />
    </UiEmpty>
    <UiEmpty v-else-if="old" icon="update" title="Your server needs an update" body="This screen works with a newer CheapHunter Forecast server." data-test="activity-old">
      <UiButton title="Try again" icon="refresh" :loading="loading" @click="load" />
      <UiButton title="Back to the forecast" kind="secondary" @click="push('/forecast')" />
    </UiEmpty>
    <template v-else>
      <div v-if="animals.length || cameras.size" class="filters" data-test="activity-filters">
        <label>Animal
          <select :value="pick.animal" class="ch-input" data-test="activity-animal" @change="change('animal', ($event.target as HTMLSelectElement).value)">
            <option v-for="a in animals" :key="a.key" :value="a.key">{{ a.name }}</option>
          </select>
        </label>
        <label v-if="properties.length > 1">Property
          <select :value="pick.property" class="ch-input" data-test="activity-property" @change="change('property', ($event.target as HTMLSelectElement).value)">
            <option value="">All</option>
            <option v-for="p in properties" :key="p.property_id" :value="String(p.property_id)">{{ p.name }}</option>
          </select>
        </label>
        <label v-if="cameras.size > 1 || pick.place">Camera
          <select :value="pick.place" class="ch-input" data-test="activity-place" @change="change('place', ($event.target as HTMLSelectElement).value)">
            <option value="">All</option>
            <option v-if="placeMissing" :value="pick.place">{{ pick.place.slice(2) }}</option>
            <optgroup v-if="spotOptions.length" label="Watching the same spot"><option v-for="s in spotOptions" :key="s.key" :value="`s:${s.key}`">{{ s.name }}</option></optgroup>
            <optgroup label="One camera"><option v-for="c in cameraOptions" :key="c.key" :value="`c:${c.key}`">{{ c.name }}</option></optgroup>
          </select>
        </label>
      </div>
      <p class="sr" role="status">{{ loading ? 'Loading' : '' }}</p>
      <div v-if="error" class="bad" role="alert" data-test="activity-error">{{ error }}<UiButton title="Try again" kind="secondary" icon="refresh" :loading="loading" @click="load" /></div>
      <p v-if="notice" class="notice" role="status" data-test="activity-notice">{{ notice }}</p>
      <p v-if="loading && !data" class="muted wait">Loading…</p>

      <UiEmpty v-if="data && !data.watched" icon="cctv" title="No watched hours yet" :body="filtered ? 'No camera here has photos to count yet.' : 'The charts fill in once your cameras’ photos come in.'" data-test="activity-empty">
        <UiButton v-if="filtered" title="Show everything" @click="everything" />
      </UiEmpty>
      <div v-else-if="data" class="charts" :class="{ busy: loading }" :aria-busy="loading" data-test="activity-charts">
        <UiCols>
          <UiSection :title="`What this counts · ${data.name}`">
            <p class="in lead" data-test="activity-sample">{{ data.sample }}</p>
            <p class="in">
              <b v-if="data.confidence" class="tag" data-test="activity-confidence">{{ data.confidence.label }}</b>
              <span data-test="activity-outcome">Each hour a camera watched counts as a yes when there was {{ data.outcome }}.</span> Hours no camera watched are left out, never counted as “no {{ who }}”.
            </p>
            <p v-if="data.span" class="in sub">{{ data.span }}. What your cameras saw, not a forecast.</p>
            <p v-if="data.encounters" class="in sub" data-test="activity-encounters">{{ data.encounters }}</p>
            <p class="key" data-test="activity-key">
              <span><i class="k-no" />no camera watched</span><span><i class="k-few" />too few hours to say</span><span v-if="data.changes.length"><i class="k-mark" />a change at the cameras</span>
            </p>
          </UiSection>

          <UiSection title="By hour of the day">
            <p class="in">How often each hour had {{ who === 'deer' ? 'deer' : 'one' }}. The thin line is the likely range.</p>
            <ActivityBars :bars="data.clock" unit="%" what="Hour" :label="`${data.name}: share of watched hours, by hour of the day`" data-test="chart-clock" />
            <p v-if="data.rangeNote" class="in sub" data-test="range-note">{{ data.rangeNote }}</p>
            <ChartNumbers title="The numbers, by hour" :head="['Hour', 'Share', 'Likely', 'Seen / watched']" :rows="table(data.clock)" />
          </UiSection>

          <UiSection v-if="data.heat.length" title="Hours, week by week">
            <p class="in">The newest week is on top. Blue means rare sightings and red means frequent sightings. Each square shows how often cameras spotted the animal during that hour, counting only days a camera was active then.</p>
            <HourHeatmap :weeks="data.heat" :label="`${data.name}: hours of the day by week, ${data.heat.length} weeks`" />
            <ChartNumbers title="The numbers, week by hour" :head="['Week of', ...HOURS]" :rows="heatTable" />
          </UiSection>

          <template #more>
            <UiSection v-if="data.weeks.length" title="Week by week">
              <p class="in">The share of watched hours with {{ who === 'deer' ? 'deer' : 'one' }}. The thin line is the likely range.</p>
              <ActivityBars :bars="data.weeks" unit="%" :slot="9" what="Week" :label="`${data.name}: share of watched hours, by week`" data-test="chart-weeks" />
              <ChartNumbers title="The numbers, by week" :head="['Week of', 'Share', 'Likely', 'Seen / watched', 'Visits', 'Changes']" :rows="table(data.weeks, true).map((r) => ({ ...r, cells: [r.cells[0].replace('Week of ', ''), ...r.cells.slice(1)] }))" />
            </UiSection>

            <UiSection v-if="data.days.length" title="Day by day">
              <p class="in">Visits each day.</p>
              <ActivityBars :bars="data.days" :slot="7" what="Day" :label="`${data.name}: visits each day`" data-test="chart-days" />
              <ChartNumbers title="The numbers, by day" :head="['Day', 'Visits', 'Hours with one', 'Hours watched', 'Changes']" :rows="table(data.days, true)" />
            </UiSection>

            <UiSection v-if="data.changes.length" title="What changed at the cameras">
              <p class="in sub">A change can make the numbers before and after hard to compare.</p>
              <ul data-test="activity-changes"><li v-for="(c, i) in allChanges ? data.changes : data.changes.slice(0, FEW)" :key="i"><b>{{ c.when }}</b> {{ c.text }}</li></ul>
              <button v-if="data.changes.length > FEW" type="button" class="more" data-test="changes-all" @click="allChanges = !allChanges">{{ allChanges ? 'Show fewer' : `Show all ${data.changes.length}` }}</button>
            </UiSection>

            <UiSection v-for="g in groups" :key="g.id" :title="g.title">
              <table :data-test="`stats-${g.id}`">
                <thead><tr><th scope="col">{{ g.head }}</th><th scope="col">Hours with one</th><th scope="col">Counted from</th></tr></thead>
                <tbody>
                  <tr v-for="r in g.all.value ? g.rows : g.rows.slice(0, FEW)" :key="r.key">
                    <th scope="row">{{ r.name }}<small v-if="r.more">{{ r.more }}</small><small v-if="r.extra">{{ r.extra }}</small></th>
                    <td><b>{{ r.share }}</b><small v-if="r.range">likely {{ r.range }}</small></td>
                    <td>{{ r.seen }}<small v-if="r.visits">{{ r.visits }}</small></td>
                  </tr>
                </tbody>
              </table>
              <button v-if="g.rows.length > FEW" type="button" class="more" :data-test="`${g.id}-all`" @click="g.all.value = !g.all.value">{{ g.all.value ? 'Show fewer' : `Show all ${g.rows.length}` }}</button>
            </UiSection>
          </template>
        </UiCols>
        <p class="muted foot">Counts from your own photos, a guide and not a promise. Check your state’s regulations.</p>
      </div>
    </template>
  </AppPage>
</template>

<style scoped>
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 760px;
  padding: 12px 16px 0;
}
.filters label {
  flex: 1 1 5.6em;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
}
.filters select {
  display: block;
  width: 100%;
  min-height: 44px;
  margin-top: 4px;
  padding-inline: 8px 4px;
  text-overflow: ellipsis;
}
.charts {
  transition: opacity 0.15s;
}
.busy {
  opacity: 0.55;
}
.in {
  margin: 0;
  padding: 10px 14px 0;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.in:last-child {
  padding-bottom: 12px;
}
.in + .cn {
  margin-top: 10px;
}
.lead {
  font-size: 16px;
  font-weight: 600;
}
.in.sub {
  font-size: 13px;
  color: var(--ch-sub);
}
.tag {
  display: inline-block;
  margin-right: 4px;
  padding: 1px 8px;
  border: 1px solid var(--ch-field);
  border-radius: 10px;
  font-size: 12px;
}
.wait {
  padding: 40px;
  text-align: center;
}
.bad,
.notice {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ch-soft);
  font-size: 14px;
}
.bad {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
}
ul {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 10px 14px 12px;
  list-style: none;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin: 10px 0 0;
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
.k-no {
  width: 14px;
  height: 14px;
  background: repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--ch-sub) 45%, transparent) 4px 5px);
  outline: 1px solid var(--ch-line);
}
.k-few {
  width: 14px;
  border-bottom: 3px dotted var(--ch-sub);
}
.k-mark {
  border: 5px solid transparent;
  border-top: 8px solid var(--ch-ink);
  border-bottom: 0;
}
table {
  width: calc(100% - 28px);
  margin: 4px 14px;
  border-collapse: collapse;
  font-size: 14px;
}
th,
td {
  padding: 8px 0 8px 10px;
  border-bottom: 1px solid var(--ch-line);
  text-align: right;
  vertical-align: top;
  font-variant-numeric: tabular-nums;
}
tbody tr:last-child > * {
  border-bottom: 0;
}
th:first-child {
  min-width: 4.6em;
  padding-left: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
thead th {
  font-size: 13px;
  font-weight: 400;
  color: var(--ch-sub);
}
small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--ch-sub);
}
.more {
  width: 100%;
  min-height: 44px;
  border: 0;
  border-top: 1px solid var(--ch-line);
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.more:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
