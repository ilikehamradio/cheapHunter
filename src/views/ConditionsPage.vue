<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { useNav } from '../composables/nav';
import { degToCardinal } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { settings } from '../lib/settings';
import { dayOutlook, fmtTime } from '../lib/solunar';
import { currentPeriod, getForecast, type Forecast } from '../lib/weather';

const { toMap } = useNav();
const [lon, lat] = mapBus.center;
const fc = ref<Forecast | null>(null);
const stale = ref(false);
const err = ref<string | null>(null);
const loading = ref(true);

onMounted(async () => {
  try {
    const r = await getForecast(lat, lon);
    fc.value = r?.forecast ?? null;
    stale.value = !!r?.stale;
  } catch (e: any) {
    err.value = String(e?.message ?? e);
  } finally {
    loading.value = false;
  }
});

const days = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return dayOutlook(d, lat, lon, settings.shootingOffsetMin);
  }),
);
const today = computed(() => days.value[0]);
const now = computed(() => (fc.value ? currentPeriod(fc.value) : undefined));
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
const dailyFor = (date: Date) =>
  fc.value?.daily.find((x) => x.name && date.toLocaleDateString(undefined, { weekday: 'long' }) === x.name.replace(/ Night$/, ''));
function scentCone() {
  mapBus.setScentCone({ origin: 'user' });
  toMap();
}
</script>

<template>
  <AppPage title="Hunt Conditions">
    <div class="hero">
      <div class="place">{{ fc?.place ?? `${lat.toFixed(3)}, ${lon.toFixed(3)}` }}</div>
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
      <div v-else class="hero-sub">{{ err ? 'Weather unavailable offline — sun & moon times below still work.' : 'No forecast' }}</div>
      <div v-if="stale && fc" class="stale">Offline · forecast saved {{ new Date(fc.fetched).toLocaleString() }}</div>
    </div>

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
      <UiRow v-for="(p, i) in today.majors" :key="`M${i}`" :label="`Major · ${p.label}`" :value="`${fmtTime(p.start)} – ${fmtTime(p.end)}`" />
      <UiRow v-for="(p, i) in today.minors" :key="`m${i}`" :label="`Minor · ${p.label}`" :value="`${fmtTime(p.start)} – ${fmtTime(p.end)}`" />
    </UiSection>

    <UiSection v-if="huntHours.length" title="Hourly wind">
      <div class="hours">
        <div v-for="h in huntHours" :key="h.start" class="hour">
          <span class="ht">{{ new Date(h.start).toLocaleTimeString([], { hour: 'numeric' }) }}</span>
          <MdiIcon name="navigation" :size="20" color="var(--ch-brand)" :rotate="downwind(h.windFromDeg)" />
          <span>{{ h.windDir }}</span>
          <span>{{ h.windMph }} mph</span>
          <span class="hs">{{ h.temp }}°</span>
          <span v-if="h.precipPct" class="hs">{{ h.precipPct }}%</span>
        </div>
      </div>
    </UiSection>

    <UiSection title="7-day hunt forecast">
      <div v-for="(d, i) in days" :key="i" class="day">
        <div style="flex: 1; min-width: 0">
          <div class="day-name">{{ i === 0 ? 'Today' : d.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) }}</div>
          <div class="muted">Majors {{ d.majors.map((p) => fmtTime(p.start)).join(', ') }} · {{ d.moonPhaseName }}</div>
          <div v-if="dailyFor(d.date)" class="muted">{{ dailyFor(d.date)!.temp }}° · {{ dailyFor(d.date)!.short }} · {{ dailyFor(d.date)!.wind }}</div>
        </div>
        <span class="stars">{{ '★'.repeat(d.rating) }}{{ '☆'.repeat(5 - d.rating) }}</span>
      </div>
    </UiSection>
    <p class="muted" style="margin: 16px; font-size: 11px">
      Forecast: National Weather Service (weather.gov). Sun, moon and solunar times are calculated on your phone and work offline.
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
  color: #d7e6d9;
  font-size: 14px;
  font-weight: 600;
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
.stale {
  color: #ffd54f;
  font-size: 12px;
  margin-top: 8px;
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
.stars {
  color: #f9a825;
  font-size: 15px;
}
</style>
