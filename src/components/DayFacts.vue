<script setup lang="ts">
/**
 * One of the coming days, opened from its row (Forecast, and the server's own pages): its shooting light, weather and
 * moon, the server's rough best time that day, the weather hour by hour, and how often deer came in each daylight hour
 * over the last 3 weeks (plain counts).
 */
import { computed } from 'vue';
import { noun, type HourLine, type WeatherLine, type WeekLine } from '../lib/deerTimes';

const props = withDefaults(
  defineProps<{
    day: WeekLine;
    prevLabel?: string | null;
    nextLabel?: string | null;
    moon?: string | null;
    weather?: WeatherLine[];
    /** null: the server doesn't send them */
    hours?: HourLine[] | null;
    /** The animal's name */
    name?: string;
  }>(),
  { prevLabel: null, nextLabel: null, moon: null, weather: () => [], hours: null, name: undefined },
);
const emit = defineEmits<{ close: []; prev: []; next: [] }>();
const title = computed(() => {
  const n = noun(props.name);
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} by hour, last 3 weeks`;
});
</script>

<template>
  <div class="df" role="region" :aria-label="day.day" data-test="day-facts">
    <div class="df-top">
      <h3 class="df-title" data-test="day-title">{{ day.day }}</h3>
      <button type="button" class="df-btn" aria-label="Close, back to the 7 days" data-test="day-close" @click="emit('close')">✕ Close</button>
    </div>
    <div class="df-nav">
      <button type="button" class="df-btn" :disabled="!prevLabel" :aria-label="prevLabel ? `Day before: ${prevLabel}` : 'No day before'" data-test="day-prev" @click="emit('prev')">‹ {{ prevLabel ?? 'Prev' }}</button>
      <button type="button" class="df-btn" :disabled="!nextLabel" :aria-label="nextLabel ? `Day after: ${nextLabel}` : 'No day after'" data-test="day-next" @click="emit('next')">{{ nextLabel ?? 'Next' }} ›</button>
    </div>
    <dl class="df-facts">
      <div v-if="day.light"><dt>Shooting light</dt><dd>{{ day.light }}</dd></div>
      <div v-if="day.weather"><dt>Weather</dt><dd>{{ day.weather }}</dd></div>
      <div v-if="moon || day.moon"><dt>Moon</dt><dd data-test="day-moon"><span v-if="moon">{{ moon }}</span><span v-for="x in day.moon" :key="x">{{ x }}</span></dd></div>
      <div v-if="day.best"><dt>Best time</dt><dd data-test="day-best"><b>{{ day.best }}</b><span>a rough guess, with the moon counted in</span></dd></div>
    </dl>
    <template v-if="hours">
      <h4 class="df-sub">{{ title }}</h4>
      <p v-if="!hours.some((h) => h.top)" class="df-none" data-test="hours-none">No {{ noun(name) }} in these hours.</p>
      <ul v-else class="df-hours" data-test="day-hours">
        <li v-for="h in hours" :key="h.hour" :class="{ top: h.top }" data-test="day-hour">
          <span class="df-h">{{ h.label }}</span>
          <span class="df-bar" aria-hidden="true"><i :style="{ width: `${h.bar}%` }" /></span>
          <span class="df-n">{{ h.count }}</span>
        </li>
      </ul>
    </template>
    <template v-if="weather.length">
      <h4 class="df-sub">Weather by hour</h4>
      <table class="df-wx" data-test="day-weather">
        <thead class="df-sr"><tr><th>Hour</th><th>Temperature</th><th>Sky</th><th>Wind</th></tr></thead>
        <tbody>
          <tr v-for="w in weather" :key="w.hour"><th scope="row">{{ w.label }}</th><td>{{ w.temp }}</td><td>{{ w.sky }}</td><td>{{ w.wind }}</td></tr>
        </tbody>
      </table>
    </template>
    <p v-if="!day.light && !day.weather && !moon && !day.moon && !day.best && !hours && !weather.length" class="df-none">Nothing for this day yet.</p>
  </div>
</template>

<style scoped>
.df {
  padding: 12px;
  font-size: 14px;
}
.df-top,
.df-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}
.df-nav {
  margin-top: 8px;
}
.df-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}
.df-btn {
  min-height: 48px;
  padding: 0 14px;
  border: 1.5px solid var(--ch-line);
  border-radius: 24px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
}
.df-nav .df-btn {
  flex: 1;
  min-width: 0;
}
.df-btn:active:not(:disabled) {
  background: var(--ch-control);
}
.df-btn:disabled {
  opacity: 0.4;
}
.df-facts {
  display: grid;
  gap: 8px;
  margin: 12px 0 0;
}
.df-facts > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
}
.df-facts dt {
  color: var(--ch-sub);
}
.df-facts dd {
  margin: 0 0 0 auto;
  overflow-wrap: anywhere;
  text-align: right;
}
.df-facts dd > * {
  display: block;
}
.df-sub {
  margin: 16px 0 8px;
  font-size: 15px;
  font-weight: 700;
}
.df-none {
  margin: 8px 0 0;
}
.df-hours {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-variant-numeric: tabular-nums;
}
.df-hours li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 22px;
  color: var(--ch-sub);
}
.df-hours .top {
  font-weight: 700;
  color: var(--ch-ink);
}
.df-h {
  flex: none;
  width: 3.7em;
}
.df-bar {
  flex: 1;
  min-width: 0;
  height: 12px;
}
.df-bar i {
  display: block;
  height: 100%;
  border-radius: 0 4px 4px 0;
  background: color-mix(in srgb, var(--ch-sub) 55%, var(--ch-card));
}
/* the busiest hours: the bright bar and bold words */
.df-hours .top i {
  background: var(--ch-brand-ink);
}
.df-n {
  flex: none;
  min-width: 6.4em;
  text-align: right;
}
.df-wx {
  width: 100%;
  border-collapse: collapse;
}
.df-wx th,
.df-wx td {
  padding: 5px 8px 5px 0;
  border-top: 1px solid var(--ch-line);
  text-align: left;
  font-weight: 400;
}
.df-wx tbody th {
  white-space: nowrap;
  color: var(--ch-sub);
}
.df-wx td:last-child {
  padding-right: 0;
  text-align: right;
}
.df-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
