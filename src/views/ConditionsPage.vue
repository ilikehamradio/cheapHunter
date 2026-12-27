<script setup lang="ts">
import { IonRefresher, IonRefresherContent, onIonViewWillEnter } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import SavedCopyBanner from '../components/SavedCopyBanner.vue';
import AppPage from '../components/ui/AppPage.vue';
import WeatherCredit from '../components/WeatherCredit.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { useNav } from '../composables/nav';
import { peekMyLocation } from '../composables/useMyLocation';
import { useRetryWhenBack } from '../composables/useRetryWhenBack';
import { degToCardinal } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { settings } from '../lib/settings';
import { dayOutlook, fmtTime } from '../lib/solunar';
import { currentPeriod, dailyFor as dailyForecastFor, getForecast, hourPassed, type Forecast } from '../lib/weather';
import { weatherPlace, weatherPlaceLabel, type WeatherPlace } from '../lib/weatherPlace';

const { toMap } = useNav();
const { location: gps } = peekMyLocation();
/** Where the weather is for (lib/weatherPlace.ts): picked again each time the page opens, and once the map has run. */
const pickPlace = () => weatherPlace(mapBus, settings.lastCenter, gps.value?.coord);
const place = ref<WeatherPlace>(pickPlace());
const lon = computed(() => place.value.coord[0]);
const lat = computed(() => place.value.coord[1]);
const placeLabel = computed(() => weatherPlaceLabel(place.value));
/** The forecast's own place name ("Calhoun, GA"), when it has one rather than coordinates. */
const near = computed(() => (fc.value?.place && !/^-?\d/.test(fc.value.place) ? fc.value.place : null));
const fc = ref<Forecast | null>(null);
const stale = ref(false);
/** When the shown forecast was fetched (ms). */
const fetched = ref(0);
const err = ref<string | null>(null);
const loading = ref(true);
/** The phone's clock as of the last load: hours before it are grayed out. */
const nowMs = ref(Date.now());

/** force: ask the weather service now, even if the saved copy is recent (pull to refresh, signal back). */
async function load(force = false) {
  nowMs.value = Date.now();
  try {
    const r = await getForecast(lat.value, lon.value, false, force);
    fc.value = r?.forecast ?? null;
    stale.value = !!r?.stale;
    fetched.value = r?.fetched ?? 0;
    err.value = null;
  } catch (e: any) {
    err.value = String(e?.message ?? e);
  } finally {
    loading.value = false;
    nowMs.value = Date.now();
  }
}

/** Pick the place again; true when it moved (more than a rounding's worth), so the weather should load again. */
function repick(): boolean {
  const p = pickPlace();
  const moved = Math.abs(p.coord[0] - lon.value) > 0.005 || Math.abs(p.coord[1] - lat.value) > 0.005 || p.at !== place.value.at;
  place.value = p;
  return moved;
}
onIonViewWillEnter(() => {
  repick();
  void load();
});
// opened before the map ran (the app reopened on Weather): its center arrives once it loads, so use that
watch(
  () => !!mapBus.bounds,
  (ran) => {
    if (ran && repick()) void load();
  },
);
async function refresh(ev: CustomEvent) {
  await load(true);
  (ev.target as any)?.complete?.();
}
// a saved copy (or nothing) because there was no signal: try again when it's back
useRetryWhenBack(() => stale.value || (!!err.value && !fc.value), () => load(true));

const days = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return dayOutlook(d, lat.value, lon.value, settings.shootingOffsetMin);
  }),
);
const today = computed(() => days.value[0]);
const now = computed(() => (fc.value ? currentPeriod(fc.value, nowMs.value) : undefined));
// hourly wind for today's legal hours through tomorrow's
const huntHours = computed(
  () =>
    fc.value?.hourly
      .filter((h) => {
        const t = Date.parse(h.start);
        return t >= today.value.legalStart.getTime() - 3600e3 && t <= days.value[1].legalEnd.getTime();
      })
      .slice(0, 36) ?? [],
);
const downwind = (deg: number | null) => ((deg ?? 0) + 180) % 360;
const dailyFor = (date: Date) => (fc.value ? dailyForecastFor(fc.value, date) : undefined);
function scentCone() {
  mapBus.setScentCone({ origin: 'user' });
  toMap();
}
</script>

<template>
  <AppPage title="Weather">
    <ion-refresher slot="fixed" @ion-refresh="refresh">
      <ion-refresher-content />
    </ion-refresher>
    <div class="hero">
      <div class="place" data-test="weather-place">{{ placeLabel }}</div>
      <div v-if="near" class="place-near">Near {{ near }}</div>
      <div v-if="loading" class="hero-sub">Loading forecast…</div>
      <template v-else-if="now">
        <div class="temp">{{ now.temp }}°{{ now.tempUnit }}</div>
        <div class="hero-sub">{{ now.short }}</div>
        <div class="wind-row">
          <MdiIcon name="navigation" :size="30" color="#fff" :rotate="downwind(now.windFromDeg)" />
          <span class="wind">Wind from {{ now.windDir }} at {{ now.windMph }} mph</span>
        </div>
        <div class="hero-sub">Your scent drifts toward the {{ degToCardinal(downwind(now.windFromDeg)) }}</div>
      </template>
      <div v-else-if="fc" class="hero-sub">The saved forecast has run out. Sun & moon times below still work.</div>
      <div v-else class="hero-sub">{{ err ? 'Weather unavailable offline — sun & moon times below still work.' : 'No forecast' }}</div>
    </div>
    <SavedCopyBanner v-if="stale && fc" :fetched="fetched" what="weather" :now="nowMs" />

    <div v-if="now" style="padding: 12px 16px 0">
      <UiButton title="Show scent cone on map" icon="weather-windy" @click="scentCone" />
    </div>

    <UiSection title="Today's hunting times">
      <UiRow icon="weather-sunset-up" label="Legal light starts" :value="fmtTime(today.legalStart)" />
      <UiRow icon="white-balance-sunny" label="Sunrise" :value="fmtTime(today.sunrise)" />
      <UiRow icon="weather-sunset-down" label="Sunset" :value="fmtTime(today.sunset)" />
      <UiRow icon="weather-night" label="Legal light ends" :value="fmtTime(today.legalEnd)" />
      <p class="muted pad" style="margin: 0">
        Legal light uses {{ settings.shootingOffsetMin }} min before sunrise / after sunset. Check your state’s regulations — some differ.
      </p>
    </UiSection>

    <UiSection title="Moon & solunar">
      <UiRow icon="moon-waning-crescent" :label="today.moonPhaseName" :value="`${Math.round(today.moonIllum * 100)}% lit`" />
      <UiRow label="Moonrise / moonset" :value="`${fmtTime(today.moonrise)} / ${fmtTime(today.moonset)}`" />
      <UiRow v-for="(p, i) in today.majors" :key="`M${i}`" :label="`Major · ${p.label}${p.tonight ? ' (tonight)' : ''}`" :value="`${fmtTime(p.start)} – ${fmtTime(p.end)}`" />
      <UiRow v-for="(p, i) in today.minors" :key="`m${i}`" :label="`Minor · ${p.label}`" :value="`${fmtTime(p.start)} – ${fmtTime(p.end)}`" />
      <p class="muted explain" data-test="solunar-explain">
        Solunar times are when the moon is overhead or underfoot (major, about 2 hours) or rising or setting (minor, about 1 hour). Many hunters
        expect game to move more then. It's a tradition, not a promise.
      </p>
    </UiSection>

    <UiSection v-if="huntHours.length" title="Hourly wind">
      <div class="hours">
        <div v-for="h in huntHours" :key="h.start" class="hour" :class="{ past: hourPassed(h, nowMs) }">
          <span class="ht">{{ new Date(h.start).toLocaleTimeString([], { hour: 'numeric' }) }}</span>
          <MdiIcon name="navigation" :size="20" color="var(--ch-brand-ink)" :rotate="downwind(h.windFromDeg)" />
          <span>{{ h.windDir }}</span>
          <span>{{ h.windMph }} mph</span>
          <span class="hs">{{ h.temp }}°</span>
          <span v-if="h.precipPct" class="hs">{{ h.precipPct }}% rain</span>
        </div>
      </div>
    </UiSection>

    <UiSection title="Next 7 days">
      <p class="muted explain" data-test="stars-explain">Stars (1 to 5) rate each day's solunar outlook: more when a major or minor time falls near dawn or dusk, or near a new or full moon.</p>
      <div v-for="(d, i) in days" :key="i" class="day">
        <div style="flex: 1; min-width: 0">
          <div class="day-name">{{ i === 0 ? 'Today' : d.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) }}</div>
          <div class="muted">{{ d.majors.length ? `Majors ${d.majors.map((p) => fmtTime(p.start)).join(', ')}` : 'No major time' }} · {{ d.moonPhaseName }}</div>
          <div v-if="dailyFor(d.date)" class="muted">{{ dailyFor(d.date)!.temp }}° · {{ dailyFor(d.date)!.short }} · {{ dailyFor(d.date)!.wind }}</div>
        </div>
        <span class="stars" :aria-label="`Solunar outlook ${d.rating} of 5`">{{ '★'.repeat(d.rating) }}{{ '☆'.repeat(5 - d.rating) }}</span>
      </div>
    </UiSection>
    <p class="muted" style="margin: 16px; font-size: 11px">
      <WeatherCredit source="nws" />. Sun, moon and solunar times are calculated on your phone and work offline.
    </p>
  </AppPage>
</template>

<style scoped>
.hero {
  background: var(--ch-brand);
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  color: #fff;
}
.place {
  color: #eef5ef;
  font-size: 14px;
  font-weight: 600;
}
.place-near {
  color: #eef5ef;
  font-size: 13px;
  margin-top: 2px;
}
.temp {
  font-size: 52px;
  font-weight: 200;
}
.hero-sub {
  color: #e8f1ea;
  font-size: 14px;
  margin-top: 4px;
  text-align: center;
}
.wind-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
.wind {
  font-size: 18px;
  font-weight: 700;
}
.hours {
  display: flex;
  gap: 6px;
  padding: 10px;
  overflow-x: auto;
}
.hour {
  min-width: 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 8px 0;
  border-radius: 10px;
  background: var(--ch-bg);
  font-size: 12px;
}
/* an hour that has passed (an older saved copy): grayed out */
.hour.past {
  opacity: 0.35;
}
.ht {
  font-weight: 700;
}
.hs {
  font-size: 11px;
  color: var(--ch-sub);
}
.day {
  display: flex;
  align-items: center;
  padding: 14px;
  border-bottom: 1px solid var(--ch-line);
}
.day-name {
  font-size: 15px;
  font-weight: 600;
}
.explain {
  margin: 0;
  padding: 8px 16px 10px;
  font-size: 13px;
  line-height: 1.4;
}
.stars {
  color: var(--ch-star);
  font-size: 15px;
}
</style>
