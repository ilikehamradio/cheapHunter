<script setup lang="ts">
/**
 * "Moon and weather" (Forecast, and the server's own pages): how often the animal came with the moon and the weather each
 * way, from the server's counts. The bar runs from the middle (usual for those hours of the day) to more or less.
 */
import type { Conditions } from '../lib/moonWeather';

defineProps<{ data: Conditions }>();
</script>

<template>
  <div class="mw" data-test="moon-weather">
    <p class="mw-lead" data-test="mw-lead">{{ data.lead }}</p>
    <section v-for="g in data.groups" :key="g.factor" :data-test="`mw-${g.factor}`">
      <h3>{{ g.title }}</h3>
      <ul>
        <li v-for="r in g.rows" :key="r.value" :class="{ clear: r.clear }" data-test="mw-row">
          <span class="mw-l">{{ r.label }}</span>
          <span class="mw-bar" aria-hidden="true"><i :class="{ up: r.up }" :style="{ left: `${r.left}%`, width: `${r.width}%` }" /></span>
          <span class="mw-c">{{ r.change }}</span>
          <span class="mw-n">{{ r.count }}<template v-if="r.daylight"> · {{ r.daylight }}</template></span>
        </li>
      </ul>
    </section>
    <p class="mw-foot">
      {{ data.since }} The hours are the ones a camera ran, and how many had a visit. The middle line is usual for the same hours
      of the day. Bold: more than luck explains. The time of year (the rut, colder weeks) can look like moon or weather.
    </p>
  </div>
</template>

<style scoped>
.mw {
  padding: 12px;
  font-size: 14px;
  line-height: 1.35;
}
.mw p {
  margin: 0;
}
.mw h3 {
  margin: 14px 0 6px;
  font-size: 14px;
  font-weight: 700;
}
.mw ul {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.mw li {
  display: grid;
  grid-template-columns: minmax(0, 9.5em) minmax(40px, 1fr) 3.6em;
  align-items: center;
  gap: 0 8px;
}
.mw-bar {
  position: relative;
  height: 12px;
  background: linear-gradient(var(--ch-sub), var(--ch-sub)) 50% 0 / 1px 100% no-repeat, var(--ch-soft);
}
.mw-bar i {
  position: absolute;
  top: 2px;
  bottom: 2px;
  background: color-mix(in srgb, var(--ch-sub) 60%, var(--ch-card));
}
.clear .mw-bar i {
  background: var(--ch-brand-ink);
}
.mw-c {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.mw-n {
  grid-column: 1 / -1;
  font-size: 12px;
  color: var(--ch-sub);
}
.clear .mw-l,
.clear .mw-c {
  font-weight: 700;
}
.mw .mw-foot {
  margin-top: 14px;
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
