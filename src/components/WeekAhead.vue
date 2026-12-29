<script setup lang="ts">
/**
 * The coming days (Forecast, and the server's own pages): weather, wind and shooting light, no percentages. The switch
 * (servers that rank the days) picks day order, or best first with each day's number and best time. A row is one button that opens
 * that day.
 */
import { computed } from 'vue';
import { bestFirst, canRank, type DayOrder, type WeekLine } from '../lib/deerTimes';

const props = withDefaults(defineProps<{ rows: WeekLine[]; order?: DayOrder }>(), { order: 'day' });
const emit = defineEmits<{ select: [date: string]; 'update:order': [order: DayOrder] }>();
const ORDERS: { id: DayOrder; label: string }[] = [
  { id: 'day', label: 'By day' },
  { id: 'best', label: 'Best first' },
];
const best = computed(() => props.order === 'best' && canRank(props.rows));
const ranked = computed(() => (best.value ? bestFirst(props.rows) : null));
const shown = computed(() => ranked.value ?? props.rows);
</script>

<template>
  <div class="wa" data-test="week-ahead">
    <div v-if="canRank(rows)" class="wa-order" role="group" aria-label="Order of the days">
      <button v-for="o in ORDERS" :key="o.id" type="button" :aria-pressed="order === o.id" :data-test="`order-${o.id}`" @click="emit('update:order', o.id)">{{ o.label }}</button>
    </div>
    <p v-if="best" class="wa-note" role="status" data-test="week-note">{{ ranked ? 'A rough guess from the temperature, the moon and time of year.' : 'No day stands out' }}</p>
    <p v-if="rows.some((r) => r.light)" class="wa-head" aria-hidden="true">Shooting light</p>
    <button v-for="r in shown" :key="r.date" type="button" class="wa-row" :data-date="r.date" data-test="week-row" @click="emit('select', r.date)">
      <span v-if="ranked && r.rank" class="wa-rank" data-test="week-rank"><span class="wa-sr">Number </span>{{ r.rank }}</span>
      <span class="wa-body">
        <span class="wa-top"><b>{{ r.day }}</b> <span v-if="r.light" class="wa-light"><span class="wa-sr">Shooting light </span>{{ r.light }}</span></span>
        <span v-if="r.weather" class="wa-sub">{{ r.weather }}</span>
        <span v-if="ranked && r.best" class="wa-sub" data-test="week-best">Best time {{ r.best }}</span>
        <span v-if="r.flag" class="wa-sub wa-flag" data-test="week-flag">{{ r.flag }}</span>
      </span>
      <span class="wa-go" aria-hidden="true">›</span>
    </button>
  </div>
</template>

<style scoped>
.wa-order {
  display: flex;
  margin: 12px 12px 0;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
}
.wa-order button {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 8px;
  border: 0;
  background: none;
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}
.wa-order button + button {
  border-left: 1px solid var(--ch-line);
}
.wa-order button[aria-pressed='true'] {
  background: var(--ch-brand);
  color: #fff;
}
.wa-order button:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.wa-note {
  margin: 0;
  padding: 10px 12px 0;
  font-size: 13px;
  line-height: 1.35;
  color: var(--ch-sub);
}
.wa-rank {
  flex: none;
  min-width: 1em;
  font-size: 17px;
  font-weight: 700;
  text-align: center;
  color: var(--ch-sub);
}
.wa-head {
  margin: 0;
  padding: 10px 34px 8px 12px;
  font-size: 12px;
  text-align: right;
  color: var(--ch-sub);
}
.wa-row {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  min-height: 52px;
  margin: 0;
  padding: 10px 12px;
  border: 0;
  border-top: 1px solid var(--ch-line);
  background: none;
  color: inherit;
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;
}
.wa-row:first-child {
  border-top: 0;
}
.wa-row:active {
  background: var(--ch-soft);
}
.wa-row:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.wa-body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
/* large text: the light goes under the day instead of squeezing it */
.wa-top {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 8px;
}
.wa-light {
  font-size: 13px;
}
.wa-sub {
  display: block;
  margin-top: 3px;
  font-size: 13px;
  color: var(--ch-sub);
}
.wa-flag {
  color: var(--ch-ink);
}
.wa-go {
  flex: none;
  width: 14px;
  font-size: 24px;
  line-height: 1;
  text-align: center;
  color: var(--ch-sub);
}
.wa-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
