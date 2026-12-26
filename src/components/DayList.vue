<script setup lang="ts">
/**
 * The coming days, one line each (Forecast > Best sits, and the server's own pages): the day and its best 2 hours,
 * the weather, and in a column of its own on the right the chance with its margin. The switch picks day order or best
 * first (then each row shows its rank). A whole row is one button that opens that day; a day without hours to open (the
 * 7th in the evening, or no weather yet) says what its % means right under its row.
 */
import { computed, ref, watch } from 'vue';
import { inOrder, type DayLine, type DayOrder } from '../lib/dayList';

const props = withDefaults(
  defineProps<{
    /** The days, in date order (dayLines). */
    rows: DayLine[];
    order: DayOrder;
    /** One plain line above the rows ("No day really stands out this week."). */
    note?: string | null;
    /** Why there's no %: shown in place of the rows. */
    reason?: string | null;
    /** What the % means, and through which day the photos count: small, under the rows. */
    means?: string | null;
    through?: string | null;
    /** Name each day's property (several in the selection). */
    showProperty?: boolean;
    /** The dates with no hours to open. */
    noHours?: string[];
  }>(),
  { note: null, reason: null, means: null, through: null, showProperty: false, noHours: () => [] },
);
const emit = defineEmits<{ select: [row: DayLine]; 'update:order': [order: DayOrder] }>();
const shown = computed(() => inOrder(props.rows, props.order));
/** The day whose words are open under its row (only one without hours to open). */
const told = ref<string | null>(null);
watch(() => props.rows, () => (told.value = null));
function tap(r: DayLine) {
  if (!props.noHours.includes(r.date)) emit('select', r);
  else told.value = told.value === r.date ? null : r.date;
}
const ORDERS: { id: DayOrder; label: string }[] = [
  { id: 'day', label: 'By day' },
  { id: 'best', label: 'Best first' },
];
</script>

<template>
  <div class="days" data-test="day-list">
    <p v-if="reason" class="days-reason" data-test="days-reason">{{ reason }}</p>
    <template v-else-if="rows.length">
      <div v-if="rows.length > 1" class="days-order" role="group" aria-label="Order of the days">
        <button v-for="o in ORDERS" :key="o.id" type="button" :aria-pressed="order === o.id" :data-test="`order-${o.id}`" @click="emit('update:order', o.id)">{{ o.label }}</button>
      </div>
      <p v-if="note" class="days-note" data-test="days-note">{{ note }}</p>
      <ul class="days-rows">
        <li v-for="r in shown" :key="r.date">
          <button type="button" class="dl" :data-date="r.date" data-test="day-line" :aria-expanded="noHours.includes(r.date) ? told === r.date : undefined" @click="tap(r)">
            <span v-if="order === 'best' && r.rank !== null" class="dl-rank" data-test="day-rank"><span class="sr-only">Number </span>{{ r.rank }}</span>
            <span class="dl-body">
              <span class="dl-when"><span class="dl-part"><b>{{ r.day }}</b><span class="dl-time"> ·</span></span> <span class="dl-part dl-time">{{ r.time }}</span></span>
              <span v-if="r.weather" class="dl-sub" data-test="day-weather">{{ r.weather }}</span>
              <span v-if="showProperty && r.property" class="dl-sub" data-test="day-property">{{ r.property }}</span>
            </span>
            <span class="dl-chance" data-test="day-chance">
              <template v-if="r.pct !== null">
                <b data-test="day-pct">{{ r.pct }}%</b><span class="sr-only"> chance</span>
                <span v-if="r.margin" class="dl-margin" data-test="day-margin">{{ r.margin }}</span>
              </template>
              <span v-else class="dl-margin">no %</span>
            </span>
            <span :class="['dl-go', { down: noHours.includes(r.date), up: told === r.date }]" aria-hidden="true">›</span>
          </button>
          <p v-if="told === r.date" class="dl-told" role="status" data-test="day-told">{{ r.opened ? `${r.opened} ` : '' }}Its hour by hour isn’t in yet.<span v-if="r.other" class="dl-other" data-test="day-other">{{ r.other }}</span></p>
        </li>
      </ul>
      <p v-if="means || through" class="days-foot" data-test="days-foot">
        <span v-if="means">{{ means }}</span>
        <span v-if="through">{{ through }}</span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.days-order {
  display: flex;
  margin: 12px 14px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
}
.days-order button {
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
.days-order button + button {
  border-left: 1px solid var(--ch-line);
}
.days-order button[aria-pressed='true'] {
  background: var(--ch-brand);
  color: #fff;
}
.days-order button:focus-visible,
.dl:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.days-note,
.days-reason,
.days-foot {
  margin: 0;
  padding: 0 14px 12px;
  font-size: 14px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.days-reason {
  padding-top: 12px;
}
.days-foot {
  padding-top: 10px;
  font-size: 12px;
  text-wrap: pretty; /* never one word alone on the last line */
  color: var(--ch-sub);
}
.days-foot > span {
  display: block;
}
.days-rows {
  margin: 0;
  padding: 0;
  list-style: none;
}
.dl {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 60px;
  margin: 0;
  padding: 10px 14px;
  border: 0;
  border-top: 1px solid var(--ch-line);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* nothing above the first row: no line under the card's own edge */
.days > .days-rows:first-child li:first-child .dl {
  border-top: 0;
}
.days-rows {
  border-bottom: 1px solid var(--ch-line);
}
.dl-other {
  display: block;
  margin-top: 8px;
}
.dl-told {
  margin: 0;
  padding: 0 14px 12px;
  font-size: 14px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.dl:active {
  background: var(--ch-soft);
}
.dl-rank {
  flex: none;
  min-width: 1em;
  font-size: 17px;
  font-weight: 700;
  text-align: center;
  color: var(--ch-sub);
}
.dl-body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.dl-body > span {
  display: block;
}
.dl-when {
  font-size: 15px;
}
/* the day and the hours each stay whole: a narrow phone or large text wraps between them */
.dl-part {
  display: inline-block;
  max-width: 100%;
}
.dl-when b {
  font-weight: 700;
}
.dl-time,
.dl-sub {
  color: var(--ch-sub);
}
.dl-sub {
  margin-top: 2px;
  font-size: 13px;
}
.dl-chance {
  flex: none;
  max-width: 45%;
  text-align: right;
}
.dl-chance > b {
  display: block;
  font-size: 28px;
  font-weight: 800;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
  color: var(--ch-brand-ink);
}
.dl-margin {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ch-sub);
}
.dl-go {
  flex: none;
  font-size: 24px;
  line-height: 1;
  color: var(--ch-sub);
}
/* opens in place, not in the grid below */
.dl-go.down {
  transform: rotate(90deg);
}
.dl-go.up {
  transform: rotate(-90deg);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
@media (max-width: 360px) {
  .days-order {
    margin-inline: 10px;
  }
  .days-note,
  .days-reason,
  .days-foot,
  .dl-told {
    padding-inline: 10px;
  }
  .dl {
    gap: 6px;
    padding: 10px;
  }
}
</style>
