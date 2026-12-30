<script setup lang="ts">
/** How it did week by week: one line in words, the chart, what changed at the cameras, and every number in a table, folded. */
import { computed } from 'vue';
import { beatLine, pct, weeksLine, WEEKS_MAX, WEEKS_MIN, type Change, type Week } from '../lib/accuracyParts';
import WeekChart from './WeekChart.vue';

const props = defineProps<{ weeks: Week[]; changes: Change[]; label: string }>();
const errors = computed(() => props.weeks.filter((w) => w.error !== null && w.usual !== null));
const from = computed(() => props.weeks[Math.max(0, props.weeks.length - WEEKS_MAX)]?.start ?? 0);
/** Newest first, only those the chart can show. */
const near = computed(() => props.changes.filter((c) => c.t >= from.value).reverse());
const newest = computed(() => [...props.weeks].reverse());
</script>

<template>
  <div v-if="weeks.length >= WEEKS_MIN" data-test="weekly">
    <p class="in">{{ weeksLine(weeks) }}</p>
    <WeekChart :weeks="weeks" :changes="near" :label="label" />
    <ul v-if="near.length" class="in changes" data-test="weekly-changes">
      <li v-for="(c, i) in near.slice(0, 3)" :key="i"><i class="dia" aria-hidden="true" /><span><b>{{ c.date }}</b> {{ c.text }}</span></li>
    </ul>
    <details data-test="weekly-table">
      <summary>Every week in numbers</summary>
      <template v-if="errors.length">
        <p class="in">{{ beatLine(errors) }} Smaller is better.</p>
        <WeekChart v-if="errors.length >= WEEKS_MIN" :weeks="errors" errors label="Error each week, this forecast against the season’s average" />
      </template>
      <div class="scroll" tabindex="0" role="region" aria-label="Every week in numbers">
        <table>
          <thead><tr><th scope="col">Week of</th><th scope="col">Said</th><th scope="col">Seen</th><th scope="col">Hours</th><template v-if="errors.length"><th scope="col">Error</th><th scope="col">Usual</th></template></tr></thead>
          <tbody>
            <tr v-for="w in newest" :key="w.start"><th scope="row">{{ w.label }}</th><td>{{ pct(w.said) }}</td><td>{{ pct(w.seen) }}</td><td>{{ w.hours.toLocaleString() }}</td><template v-if="errors.length"><td>{{ w.error?.toFixed(3) ?? '–' }}</td><td>{{ w.usual?.toFixed(3) ?? '–' }}</td></template></tr>
          </tbody>
        </table>
      </div>
      <template v-if="near.length > 3">
        <h4 class="in">Every change</h4>
        <ul class="in changes"><li v-for="(c, i) in near" :key="i"><i class="dia" aria-hidden="true" /><span><b>{{ c.date }}</b> {{ c.text }}</span></li></ul>
      </template>
    </details>
  </div>
</template>

<style scoped src="./accuracy.css"></style>
<style scoped>
.changes {
  display: grid;
  gap: 6px;
  padding-top: 0;
  list-style: none;
  font-size: 13px;
}
.changes li {
  display: flex;
  gap: 10px;
}
.dia {
  flex: none;
  width: 7px;
  height: 7px;
  margin-top: 6px;
  background: var(--ch-ink);
  transform: rotate(45deg);
}
</style>
