<script setup lang="ts">
/**
 * "Hour by hour" (Forecast): the likely range for each hour of a day, with the estimate as a line in it and a dotted line for how it
 * usually is; what the numbers stand on; and the same as a table. The page picks the day, so it's the one opened in the week.
 */
import { computed } from 'vue';
import ActivityBars from './ActivityBars.vue';
import ChartNumbers from './ChartNumbers.vue';
import { scaleTop, type ChartBar } from '../lib/activityStats';
import { hourTick, type HourDay, type Hourly } from '../lib/hourly';

const props = defineProps<{ data: Hourly; date?: string | null; /** Where, when there's more than one place */ where?: string | null }>();
const emit = defineEmits<{ day: [date: string] }>();
const i = computed(() => Math.max(0, props.data.days.findIndex((d) => d.date === props.date)));
const day = computed<HourDay | undefined>(() => props.data.days[i.value]);
const barsOf = (d: HourDay): ChartBar[] => Array.from({ length: 24 }, (_, hour) => {
  const h = d.hours.find((x) => x.hour === hour), base = { key: String(hour), tick: hourTick(hour) };
  if (!h) return { ...base, label: '', says: '', value: null, none: 'blank', cells: [] };
  return { ...base, label: h.span, says: `likely ${h.range}. Estimate ${h.estimate}${h.usual === null ? '' : `, usual ${h.usualText}`}.`, value: h.pct, low: h.low, high: h.high, usual: h.usual, cells: [h.range, h.estimate, h.usualText] };
});
const bars = computed(() => (day.value ? barsOf(day.value) : []));
/** One scale for every day, so a low day looks low. */
const top = computed(() => scaleTop(props.data.days.flatMap(barsOf), 10));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

<template>
  <div class="hc" data-test="hour-chances">
    <p v-if="data.note || !day" class="hc-p" data-test="hourly-note">{{ data.note ?? 'Nothing for these days yet.' }}</p>
    <template v-else>
      <div class="hc-nav">
        <button type="button" class="hc-btn" :disabled="!i" :aria-label="i ? `Day before: ${data.days[i - 1].label}` : 'No day before'" data-test="hourly-prev" @click="emit('day', data.days[i - 1].date)">‹</button>
        <h3 aria-live="polite" data-test="hourly-day">{{ day.label }}<small v-if="where">{{ where }}</small></h3>
        <button type="button" class="hc-btn" :disabled="i >= data.days.length - 1" :aria-label="i < data.days.length - 1 ? `Day after: ${data.days[i + 1].label}` : 'No day after'" data-test="hourly-next" @click="emit('day', data.days[i + 1].date)">›</button>
      </div>
      <p class="hc-p hc-top" data-test="hourly-top">{{ day.top }}</p>
      <p class="hc-p hc-sub">The chance of {{ data.outcome }}, just come or already there. An estimate, not a promise. Best sits and best times are about a new visit beginning, so their numbers differ.</p>
      <ActivityBars :bars="bars" :top="top" unit="%" forecast :history="!data.model" what="Hour" :label="`${day.label}, the chance in each hour`" />
      <p class="hc-key" aria-hidden="true">
        <span><i :class="['k-range', { history: !data.model }]" />likely range, line = estimate</span>
        <span v-if="data.usual"><i class="k-usual" />usual, from your history</span>
      </p>
      <div class="hc-basis" data-test="hourly-basis">
        <p><b v-if="data.confidence" class="hc-tag" data-test="hourly-confidence">{{ data.confidence.label }}</b> <span data-test="hourly-source">{{ data.source }}</span></p>
        <dl v-if="data.facts.length" data-test="hourly-facts"><template v-for="[k, v] in data.facts" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>
        <ul v-if="data.why.length"><li v-for="w in data.why" :key="w">{{ w }}</li></ul>
        <p v-if="data.usual" class="hc-sub">{{ data.usual }}</p>
        <p v-if="data.held" class="hc-sub" data-test="hourly-held">{{ data.held }}</p>
      </div>
      <ChartNumbers title="The numbers, hour by hour" :head="['Hour', 'Likely', 'Estimate', 'Usual']" :rows="day.hours.map((h) => ({ key: String(h.hour), cells: [h.span, cap(h.range), cap(h.estimate), cap(h.usualText)] }))" />
    </template>
  </div>
</template>

<style scoped>
.hc-p {
  margin: 0;
  padding: 10px 14px 0;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.hc-p:only-child {
  padding-bottom: 10px;
}
.hc-top {
  font-size: 16px;
  font-weight: 600;
}
.hc-sub {
  font-size: 13px;
  color: var(--ch-sub);
}
.hc-p.hc-sub {
  padding-top: 2px;
}
.hc-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 0;
}
h3 {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 16px;
  text-align: center;
  overflow-wrap: anywhere;
}
h3 small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--ch-sub);
}
.hc-btn {
  flex: none;
  width: 48px;
  height: 48px;
  border: 1.5px solid var(--ch-line);
  border-radius: 24px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}
.hc-btn:disabled {
  opacity: 0.4;
  cursor: default;
}
.hc-btn:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: 2px;
}
.hc-key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 10px 14px;
  border-top: 1px solid var(--ch-line);
  font-size: 12px;
  color: var(--ch-sub);
}
.hc-key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.k-range {
  width: 12px;
  height: 16px;
  border-radius: 3px;
  background: linear-gradient(var(--ch-brand-ink), var(--ch-brand-ink)) center / 100% 3px no-repeat, color-mix(in srgb, var(--ch-brand-ink) 42%, var(--ch-card));
}
.k-range.history {
  background: linear-gradient(var(--ch-sub), var(--ch-sub)) center / 100% 3px no-repeat, color-mix(in srgb, var(--ch-sub) 35%, var(--ch-card));
}
.k-usual {
  width: 18px;
  border-top: 2px dotted var(--ch-ink);
}
.hc-basis {
  display: grid;
  gap: 6px;
  padding: 10px 14px;
  border-top: 1px solid var(--ch-line);
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.hc-basis p,
.hc-basis ul,
.hc-basis dl,
.hc-basis dd {
  margin: 0;
}
.hc-basis dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px 12px;
}
.hc-basis dt {
  color: var(--ch-sub);
}
.hc-basis dd {
  text-align: right;
}
.hc-basis ul {
  padding-left: 1.2em;
  font-size: 13px;
}
.hc-tag {
  display: inline-block;
  margin-right: 4px;
  padding: 1px 8px;
  border: 1px solid var(--ch-field);
  border-radius: 10px;
  font-size: 12px;
}
</style>
