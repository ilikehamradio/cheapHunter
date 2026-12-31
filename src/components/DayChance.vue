<script setup lang="ts">
/**
 * "Chance for a day" (Forecast, and the server's own pages): the forecast big on the right with its honest range, what was really
 * seen as a plain count beside it, and how such forecasts did on past days, opened with a tap.
 */
import type { DayChance } from '../lib/accuracy';

defineProps<{ data: DayChance; showProperty?: boolean }>();
</script>

<template>
  <div class="dc" data-test="day-chance">
    <p v-if="data.note" class="dc-p" data-test="day-note">{{ data.note }}</p>
    <template v-else>
      <p class="dc-p dc-sub">Estimated chances for a single day. The 24-hour estimate includes daytime and nighttime visits.</p>
      <div v-for="r in data.rows" :key="r.id" class="dc-row" :data-test="`day-${r.id}`">
        <span class="dc-body">
          <b>{{ r.label }}</b>
          <span class="dc-sub">{{ r.seen }}</span>
          <span v-if="showProperty && r.property" class="dc-sub">{{ r.property }}</span>
        </span>
        <span class="dc-num"><b>{{ r.pct }}%</b><span class="dc-sub">{{ r.range }}</span></span>
      </div>
      <details v-if="data.rows.some((r) => r.check)" data-test="day-check">
        <summary>How close has it been?</summary>
        <template v-for="r in data.rows" :key="r.id"><p v-if="r.check" class="dc-p dc-sub">{{ r.check }}</p></template>
        <p class="dc-p dc-sub">Each past prediction used only earlier days. The forecast uses the season’s records and may give recent days more weight. The range is what luck alone can do with so few days, 8 times out of 10.</p>
      </details>
    </template>
  </div>
</template>

<style scoped>
.dc-p {
  margin: 0;
  padding: 10px 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.dc-sub {
  font-size: 13px;
  color: var(--ch-sub);
}
.dc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-top: 1px solid var(--ch-line);
}
.dc-body,
.dc-num {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.dc-num {
  flex: none;
  text-align: right;
}
.dc-num b {
  font-size: 24px;
  line-height: 1.1;
}
details {
  border-top: 1px solid var(--ch-line);
}
summary {
  min-height: 44px;
  padding: 12px;
  box-sizing: border-box;
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-brand-ink);
  cursor: pointer;
}
summary:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
details .dc-p {
  padding-top: 0;
}
</style>
