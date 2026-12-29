<script setup lang="ts">
// The day opened on the Season log's calendar, in facts: how long a camera ran, the weather, sun and moon, when someone
// was at a camera, and the shown visits by hour with shooting light under them. The same facts as the server's older web
// page. Whatever isn't known is left out.
import { computed } from 'vue';
import WeatherCredit from './WeatherCredit.vue';
import { fmtClock, type DayFacts, type Season } from '../lib/serverPhotos';

const props = defineProps<{ day: string; season: Season; /** The shown visits' start times that day */ starts: string[] }>();

const f = computed<DayFacts | undefined>(() => props.season.facts[props.day]);
const at = (hhmm: string) => fmtClock(`${props.day}T${hhmm}`);
const ran = computed(() => {
  const h = props.season.covered[props.day];
  if (h === undefined) return null;
  return h <= 0 ? 'No photos for 3 days or more around this day' : h < 24 ? `Camera likely on ${h} of 24 hours` : 'Camera likely on all day';
});
const sky = computed(() => {
  const x = f.value;
  if (!x) return '';
  const lo = x.low ?? x.high, hi = x.high ?? x.low;
  return [
    lo === null || hi === null ? '' : lo === hi ? `${lo}°F` : `${lo}${lo < 0 ? ' to ' : '–'}${hi}°F`,
    x.cloud === null ? '' : x.cloud < 30 ? 'clear' : x.cloud < 70 ? 'partly cloudy' : 'overcast',
    x.wind === null ? '' : `wind to ${Math.round(x.wind)} mph`,
    x.rain ? `rain ${x.rain}″` : '',
  ].filter(Boolean).join(' · ');
});
const sun = computed(() => {
  const x = f.value;
  if (!x) return '';
  return [x.sunrise && x.sunset ? `Sunrise ${at(x.sunrise)}, sunset ${at(x.sunset)}` : '', x.moon ? `${x.moon}${/moon|quarter/.test(x.moon) ? '' : ' moon'}` : ''].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase());
});
const people = computed(() => props.season.people.filter((t) => t.startsWith(props.day)).map(fmtClock));

const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
/** Shooting light (about 30 minutes either side of the sun), in hours of the day. */
const light = computed(() => {
  const h = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60, x = f.value;
  return x?.sunrise && x.sunset && x.sunrise < x.sunset ? { from: Math.max(0, h(x.sunrise) - 0.5), to: Math.min(24, h(x.sunset) + 0.5) } : null;
});
const drops = computed(() => (props.season.drops && props.day >= props.season.drops.since ? props.season.drops.hours : []));
const hours = computed(() => {
  const n = Array.from({ length: 24 }, () => 0);
  for (const s of props.starts) if (s.startsWith(props.day)) n[Number(s.slice(11, 13))]++;
  const most = Math.max(1, ...n);
  return n.map((v, h) => ({ h, n: v, q: v ? Math.max(1, Math.ceil((5 * v) / most)) : 0, said: `${hourName(h)}: ${v} visit${v === 1 ? '' : 's'}${drops.value.includes(h) ? ', feeder drop' : ''}` }));
});
const some = computed(() => hours.value.some((x) => x.n));
const spoken = computed(() => `Visits by hour. ${hours.value.filter((x) => x.n || drops.value.includes(x.h)).map((x) => x.said).join('. ')}.`);
</script>

<template>
  <div class="facts" data-test="day-facts">
    <p v-if="ran || sky" data-test="day-ran">{{ [ran, sky].filter(Boolean).join(' · ') }}</p>
    <p v-if="sky" class="credit" data-test="day-credit"><WeatherCredit source="open-meteo" /></p>
    <p v-if="sun" data-test="day-sun">{{ sun }}</p>
    <p v-if="people.length" data-test="day-people">Someone was at a camera: {{ people.join(', ') }}</p>
    <div v-if="some" class="hours" role="img" :aria-label="spoken" data-test="day-hours">
      <div class="cells"><i v-for="x in hours" :key="x.h" :class="`q${x.q}`" :title="x.said">{{ x.n || '' }}</i></div>
      <div class="light"><b v-if="light" :style="{ left: `${(100 * light.from) / 24}%`, width: `${(100 * (light.to - light.from)) / 24}%` }" /></div>
      <div v-if="drops.length" class="drops"><b v-for="h in drops" :key="h" :style="{ left: `${(100 * (h + 0.5)) / 24}%` }">▼</b></div>
      <div class="axis"><span>12 AM</span><span>6 AM</span><span>noon</span><span>6 PM</span></div>
      <div class="key"><span>Visits by hour</span><span v-if="light"><u /> shooting light (approx.)</span><span v-if="drops.length">▼ feeder drop</span></div>
    </div>
  </div>
</template>

<style scoped>
.credit {
  font-size: 12px;
  color: var(--ch-sub);
}
.facts {
  margin: 4px 0 12px;
  font-size: 13px;
  color: var(--ch-sub);
}
.facts p {
  margin: 0 0 2px;
}
.hours {
  margin-top: 10px;
}
.cells {
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  gap: 1px;
}
.cells i {
  min-height: 1.84em;
  line-height: 1.84;
  border-radius: 3px;
  text-align: center;
  font-style: normal;
  font-size: 12px;
  font-weight: 700;
  color: #111;
  background: var(--ch-soft-2);
}
.cells .q1 {
  background: #2f6fcf;
  color: #fff;
}
.cells .q2 {
  background: #9fd0f0;
}
.cells .q3 {
  background: #f7d443;
}
.cells .q4 {
  background: #f58533;
}
.cells .q5 {
  background: #c9281c;
  color: #fff;
}
.light,
.drops {
  position: relative;
  height: 4px;
  margin-top: 3px;
}
.light b {
  position: absolute;
  height: 4px;
  border-radius: 2px;
  background: var(--ch-sub);
}
.drops {
  height: auto;
  font-size: 10px;
  line-height: 1.2;
  min-height: 1.2em;
}
.drops b {
  position: absolute;
  transform: translateX(-50%);
}
.axis {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  font-size: 11px;
}
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-top: 4px;
  font-size: 12px;
}
.key u {
  display: inline-block;
  width: 16px;
  height: 4px;
  border-radius: 2px;
  vertical-align: middle;
  background: var(--ch-sub);
}
</style>
