<script setup lang="ts">
/**
 * Patterns: the whole season at a glance (the server web app's Patterns, renderPatterns in webapp/app.js): totals,
 * when to expect each animal, its best hours, and what moves the odds. The same Cameras choice as This week and the
 * Season log (forecastPick). Shown as one card per animal, so nothing is cut off on a phone; wide screens put two
 * cards side by side. Stays on screen while it reloads (no flicker), with a small spinner in the header.
 */
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref, shallowRef } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import { bestHours, createChfClient, normalizePatterns, oddsCards, oddsPct, oddsWhen, spanHours, type OddsCard, type Patterns } from '../../lib/chf/client';
import { clearPick, explainError, forecastPick, forecastServer, getForecast, pickedSelection, selectionQuery } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { allLabel, cameraPickGroups, cameraPickValue, mixLabel, parseCameraPick } from '../../lib/cameraPick';
import CameraMix from '../../components/CameraMix.vue';
import { cap, hourSpan, oddsWords, perDay } from '../../lib/plainWords';
import { fmtClock, fmtDay, normalizeSeason, type Season } from '../../lib/serverPhotos';
import { canSeePatterns } from '../../lib/shareAccess';

const pat = shallowRef<Patterns | null>(null);
const season = shallowRef<Season | null>(null);
const odds = shallowRef<OddsCard[]>([]);
const loading = ref(false);
const error = ref('');
const admin = computed(() => forecastServer.pairing?.role === 'admin');
const allowed = computed(() => canSeePatterns(forecastServer.pairing));

let run = 0;
async function load() {
  const p = forecastServer.pairing;
  if (!p || !allowed.value) return;
  const mine = ++run;
  loading.value = true;
  error.value = '';
  const sel = pickedSelection();
  try {
    const client = createChfClient({ base: p.url, token: p.token });
    const [raw, fc] = await Promise.all([client.seasonRaw(selectionQuery(sel)), getForecast(sel).catch(() => null)]);
    if (mine !== run) return;
    pat.value = normalizePatterns(raw);
    season.value = normalizeSeason(raw);
    odds.value = oddsCards(fc).filter((c) => c.up.length || c.down.length || c.trend);
  } catch (e) {
    if (mine !== run) return;
    // a camera picked on another screen that this key can't see any more: back to all of them, once
    if (e instanceof HttpError && (e.status === 403 || e.status === 404) && pickedSelection()) {
      clearPick();
      return load();
    }
    error.value = explainError(e);
  } finally {
    if (mine === run) loading.value = false;
  }
}
onIonViewWillEnter(() => void load());

// ---- the Cameras picker (the same one as the Season log)
const cams = computed(() =>
  season.value ? Object.entries(season.value.cameras).map(([camera, name]) => ({ camera, name, property_id: season.value!.cameraProperty[camera] })) : [],
);
const camGroups = computed(() => (season.value ? cameraPickGroups(season.value.properties, cams.value, forecastPick.propertyId) : []));
const camAll = computed(() => allLabel(camGroups.value));
const camValue = computed(() => cameraPickValue(forecastPick.propertyId, forecastPick.cameraId, forecastPick.mix));
const camTitle = computed(() => (forecastPick.mix ? mixLabel(cams.value, forecastPick.mix) : null) ?? camGroups.value.flatMap((g) => g.opts).find((o) => o.value === camValue.value)?.title ?? camAll.value);
/** The checklist of cameras ("Pick cameras…") is open under the picker. */
const mixing = ref(false);
function pickMix(p: Partial<typeof forecastPick>) {
  mixing.value = false;
  Object.assign(forecastPick, p);
  void load();
}
function pickCameras(v: string) {
  if (v === 'mix') return void (mixing.value = true);
  mixing.value = false;
  if (v === camValue.value) return;
  Object.assign(forecastPick, parseCameraPick(v, (c) => season.value?.cameraProperty[c]));
  void load();
}

// ---- words
const n = (v: number) => v.toLocaleString('en-US');
const tiles = computed(() => {
  const t = pat.value?.tiles;
  if (!t) return [];
  return [
    ...(t.photos === null ? [] : [{ v: t.photos, k: 'photos' }]),
    { v: t.visits, k: 'animal visits' },
    { v: t.cameraDays, k: 'days the cameras were on' },
    ...(t.deer ? [{ v: t.deer, k: 'deer visits' }] : []),
    ...(t.buck ? [{ v: t.buck, k: 'buck visits' }] : []),
    ...(t.doe ? [{ v: t.doe, k: 'doe visits' }] : []),
  ];
});
const bestTime = (h: number | null) => (h === null ? 'not clear yet' : spanHours(h, 2));
const likes = (r: Patterns['rows'][number]) => [r.temp && r.temp.replace(/^Below/, 'below'), r.moon && `${r.moon.toLowerCase()} moon`].filter(Boolean).join(', ');
const lastSeen = (ts: string | null) => (ts ? `${fmtDay(ts.slice(0, 10))}, ${fmtClock(ts)}` : 'not yet');
const nameOf = (g: string) => pat.value?.names[g] ?? g;
function hoursWords(g: string) {
  const top = bestHours(pat.value?.tod[g]);
  if (!top.length) return 'no hour stands out yet';
  const w = top.map((x) => `${hourSpan(x.hour)} (${perDay(x.perDay)})`);
  return 'most often ' + (w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}` : w[0]);
}
/** The busiest hour, as a clock span ("7–8 AM"), or '' when none stands out. */
const busiest = (g: string) => {
  const top = bestHours(pat.value?.tod[g], 1)[0];
  return top ? hourSpan(top.hour) : '';
};
/** A time-of-day strip: 24 cells, 0 (none) to 5 (busiest hour of that animal). */
function strip(g: string): number[] {
  const row = pat.value?.tod[g] ?? [];
  const mx = Math.max(0, ...row);
  return row.map((v) => (v > 0 && mx > 0 ? Math.max(1, Math.min(5, Math.ceil((5 * v) / mx))) : 0));
}
const chip = (f: string, v: string, x: number) => {
  const w = oddsWords(x);
  return `${oddsWhen(f, v)}: ${w}${w === 'about usual' ? '' : oddsPct(x)}`;
};
const trendWords = (t: { recent: number; season: number }) => {
  const r = t.recent / t.season;
  const word = r > 1.25 ? 'busier than' : r < 0.8 ? 'quieter than' : 'about the same as';
  return `Last 2 weeks: ${perDay(t.recent)}, ${word} the whole season (${perDay(t.season)}).`;
};
const empty = computed(() => !!pat.value && !pat.value.first && !pat.value.tiles.photos);
</script>

<template>
  <AppPage title="Patterns">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" data-test="patterns-loading" />
    </template>
    <div class="pat">
      <p v-if="!allowed" class="note" data-test="patterns-no-scope">This key doesn't include patterns. Ask the owner to share the season log and patterns.</p>
      <template v-else>
        <p class="note">The whole season at a glance: when each animal shows up and what brings it in. From your own photos, not a promise.</p>
        <label v-if="cams.length >= 2" class="pick" data-test="cams">
          <span class="cam-word">Cameras:</span>
          <select :value="mixing ? 'mix' : camValue" :title="camTitle" aria-label="Cameras (the whole forecast follows this)" data-test="pick-cameras" @change="pickCameras(($event.target as HTMLSelectElement).value)">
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
        <CameraMix v-if="mixing && season" class="mixbox" :cameras="cams" :properties="season.properties" :selection="pickedSelection()" @pick="pickMix" @cancel="mixing = false" />
        <button v-else-if="forecastPick.mix" type="button" class="mixchange" data-test="mix-change" @click="mixing = true">Change these cameras</button>

        <div v-if="error" class="err" role="alert" data-test="patterns-error">
          <p>{{ error }}</p>
          <UiButton title="Try again" kind="secondary" icon="refresh" @click="load" />
        </div>

        <template v-if="pat">
          <div v-if="empty" class="emptycard" data-test="patterns-empty">
            <p>No photos yet{{ camValue !== 'all' ? ' from these cameras' : '' }}. Patterns show up here once photos come in.</p>
            <a v-if="admin" href="/next/forecast/upload" class="link" @click.prevent="$router.push('/forecast/upload')">Upload photos</a>
          </div>
          <template v-else>
            <div class="tiles" data-test="patterns-tiles">
              <div v-for="t in tiles" :key="t.k" class="tile">
                <div class="v">{{ n(t.v) }}</div>
                <div class="k">{{ t.k }}</div>
              </div>
            </div>
            <!-- photos dated in the future (a wrong camera clock) are left out: which cameras, for the owner -->
            <p v-if="admin && pat.futureNote" class="note" data-test="patterns-future">{{ pat.futureNote }}</p>

            <h2 class="h">When to expect what</h2>
            <p v-if="!pat.rows.length" class="note">No animal visits counted yet.</p>
            <div class="grid">
              <article v-for="r in pat.rows" :key="r.group" class="card two" data-test="pattern-row">
                <div class="left">
                  <h3>{{ r.name }}</h3>
                  <p>Best time: <b>{{ bestTime(r.bestHour) }}</b><template v-if="r.light"> · best light: {{ r.light.toLowerCase() }}</template></p>
                  <p v-if="likes(r)">Likes: {{ likes(r) }}</p>
                  <p>{{ cap(perDay(r.perDay)) }} · most in one photo: {{ r.most }}</p>
                  <p class="sub">Last seen {{ lastSeen(r.last) }}</p>
                </div>
                <div class="right" data-test="pattern-visits">
                  <b class="big">{{ n(r.visits) }}</b>
                  <span class="unit">visit{{ r.visits === 1 ? '' : 's' }}</span>
                </div>
              </article>
            </div>

            <template v-if="pat.groups.length">
              <h2 class="h">Time of day</h2>
              <p class="note">When each animal shows up most, by hour. The more visits, the darker; orange = its busiest.</p>
              <div class="grid">
                <article v-for="g in pat.groups" :key="g" class="card" data-test="tod-row">
                  <div class="two">
                    <h3 class="left">{{ nameOf(g) }}</h3>
                    <div v-if="busiest(g)" class="right" data-test="tod-best">
                      <b class="mid">{{ busiest(g) }}</b>
                      <span class="unit">busiest hour</span>
                    </div>
                  </div>
                  <div class="strip" role="img" :aria-label="`${nameOf(g)}: ${hoursWords(g)}`">
                    <i v-for="(q, h) in strip(g)" :key="h" :class="`q${q}`" />
                  </div>
                  <div class="axis" aria-hidden="true"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span></div>
                  <p>{{ cap(hoursWords(g)) }}.</p>
                </article>
              </div>
            </template>

            <template v-if="odds.length">
              <h2 class="h">What moves the odds</h2>
              <p class="note">What the forecast learned from your cameras: conditions that made a visit more or less likely than usual. Estimates, not a promise.</p>
              <div class="grid">
                <article v-for="c in odds" :key="c.group" class="card" data-test="odds-card">
                  <h3>{{ c.name }}</h3>
                  <ul class="chips">
                    <li v-for="u in c.up" :key="'u' + u.factor + u.value" class="chip up">{{ chip(u.factor, u.value, u.x) }}</li>
                    <li v-for="d in c.down" :key="'d' + d.factor + d.value" class="chip down">{{ chip(d.factor, d.value, d.x) }}</li>
                    <li v-if="!c.up.length && !c.down.length" class="sub">Nothing stands out yet.</li>
                  </ul>
                  <p v-if="c.trend" class="sub">{{ trendWords(c.trend) }}</p>
                </article>
              </div>
            </template>
          </template>
        </template>
      </template>
    </div>
  </AppPage>
</template>

<style scoped>
.pat {
  padding: 12px 16px 0;
}
.note {
  color: var(--ch-sub);
  margin: 0 0 12px;
  font-size: 14px;
}
.pick {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px;
}
.mixbox,
.mixchange {
  margin: 0 0 12px;
}
.mixchange {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--ch-brand-ink);
  text-decoration: underline;
}
.cam-word {
  font-weight: 600;
}
.pick select {
  flex: 1;
  width: 0;
  min-height: 44px;
  padding: 0 8px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 16px;
  font-weight: 600;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 8px;
}
.tile {
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  padding: 8px 10px;
}
.tile .v {
  font-size: 20px;
  font-weight: 700;
}
.tile .k {
  font-size: 12px;
  color: var(--ch-sub);
  line-height: 1.2;
}
.h {
  font-size: 17px;
  margin: 20px 0 6px;
}
.grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
}
@media (min-width: 720px) {
  .grid {
    grid-template-columns: 1fr 1fr;
  }
  .tiles {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
/* the server's wide pages: a third card to a row */
@container page (min-width: 81.25em) {
  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.card {
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  padding: 10px 14px;
}
/* the headline number sits in a right-hand column beside the details, never as a line of its own */
.two {
  display: flex;
  align-items: center;
  gap: 12px;
}
.two .left {
  flex: 1 1 auto;
  min-width: 0;
}
.two .right {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
  line-height: 1.1;
}
.big {
  font-size: 28px;
  font-weight: 700;
  color: var(--ch-brand-ink);
}
.mid {
  font-size: 18px;
  font-weight: 700;
  color: var(--ch-brand-ink);
  white-space: nowrap;
}
.unit {
  font-size: 12px;
  color: var(--ch-sub);
}
.card h3 {
  margin: 0 0 4px;
  font-size: 16px;
}
.card p {
  margin: 2px 0;
  font-size: 15px;
}
.sub {
  color: var(--ch-sub);
  font-size: 14px;
}
.strip {
  display: grid;
  grid-template-columns: repeat(24, 1fr);
  gap: 1px;
  height: 18px;
  margin: 6px 0 0;
}
.strip i {
  border-radius: 2px;
  background: var(--ch-soft-2);
}
.strip .q1 {
  background: color-mix(in srgb, var(--ch-brand) 25%, var(--ch-soft-2));
}
.strip .q2 {
  background: color-mix(in srgb, var(--ch-brand) 45%, var(--ch-soft-2));
}
.strip .q3 {
  background: color-mix(in srgb, var(--ch-brand) 65%, var(--ch-soft-2));
}
.strip .q4 {
  background: color-mix(in srgb, var(--ch-brand) 85%, var(--ch-soft-2));
}
.strip .q5 {
  background: var(--ch-accent);
}
.axis {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  font-size: 11px;
  color: var(--ch-sub);
  margin-bottom: 4px;
}
.chips {
  list-style: none;
  padding: 0;
  margin: 4px 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  font-size: 14px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--ch-soft);
}
.chip.up {
  border-left: 4px solid var(--ch-brand);
}
.chip.down {
  border-left: 4px solid var(--ch-accent);
}
.err p {
  color: var(--ch-danger);
}
.emptycard {
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  padding: 14px;
}
.link {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  color: var(--ch-brand-ink);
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
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
