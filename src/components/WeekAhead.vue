<script setup lang="ts">
/**
 * The coming days in order (Forecast, and the server's own pages): weather, wind and shooting light, no percentages
 * and no ranking. A row opens that day's hours; a day without hours to open yet isn't a button.
 */
import type { WeekLine } from '../lib/deerTimes';

withDefaults(defineProps<{ rows: WeekLine[]; /** The dates whose hours can be opened */ opens?: string[] }>(), { opens: () => [] });
const emit = defineEmits<{ select: [date: string] }>();
</script>

<template>
  <div class="wa" data-test="week-ahead">
    <p v-if="rows.some((r) => r.light)" class="wa-head" aria-hidden="true">Shooting light</p>
    <component
      :is="opens.includes(r.date) ? 'button' : 'div'"
      v-for="r in rows"
      :key="r.date"
      :type="opens.includes(r.date) ? 'button' : undefined"
      class="wa-row"
      :data-date="r.date"
      data-test="week-row"
      @click="opens.includes(r.date) && emit('select', r.date)"
    >
      <span class="wa-body">
        <span class="wa-top"><b>{{ r.day }}</b> <span v-if="r.light" class="wa-light"><span class="wa-sr">Shooting light </span>{{ r.light }}</span></span>
        <span v-if="r.weather" class="wa-sub">{{ r.weather }}</span>
        <span v-if="r.flag" class="wa-sub wa-flag" data-test="week-flag">{{ r.flag }}</span>
      </span>
      <span class="wa-go" aria-hidden="true">{{ opens.includes(r.date) ? '›' : '' }}</span>
    </component>
  </div>
</template>

<style scoped>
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
}
.wa-row:first-child {
  border-top: 0;
}
button.wa-row {
  cursor: pointer;
}
button.wa-row:active {
  background: var(--ch-soft);
}
button.wa-row:focus-visible {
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
