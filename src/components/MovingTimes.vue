<script setup lang="ts">
/**
 * How often deer came by time of day (Forecast, and the server's own pages): one row per part of the day, the most
 * often first, the plain share big on the right with its count under it. A row opens what's behind it, in place.
 */
import { ref, watch } from 'vue';
import type { PartLine } from '../lib/deerTimes';

const props = withDefaults(defineProps<{ rows: PartLine[]; note?: string | null; /** shown in place of the rows */ reason?: string | null; showProperty?: boolean; /** "Midday: deer on 4 of 18 days" */ midday?: string | null }>(), { note: null, reason: null, showProperty: false, midday: null });
const open = ref<string | null>(null);
watch(() => props.rows, (r) => {
  if (!r.some((x) => x.id === open.value)) open.value = null;
});
</script>

<template>
  <div class="mv" data-test="moving">
    <p v-if="note" class="mv-note" data-test="moving-note">{{ note }}</p>
    <p v-if="!rows.length" class="mv-reason" data-test="moving-reason">{{ reason }}</p>
    <div v-for="r in rows" :key="r.id" class="mv-part">
      <button type="button" class="mv-row" :aria-expanded="open === r.id" data-test="moving-row" @click="open = open === r.id ? null : r.id">
        <span class="mv-body">
          <span class="mv-when"><b>{{ r.name }}</b><span class="mv-sub"> ·</span></span> <span class="mv-when mv-sub">{{ r.time }}</span>
          <span v-if="showProperty && r.property" class="mv-small">{{ r.property }}</span>
          <span v-if="r.trend" class="mv-small" data-test="moving-trend">
            <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true"><path :d="r.trend === 'down' ? 'M5 1v9M1.5 6.5 5 10l3.5-3.5' : 'M5 11V2M1.5 5.5 5 2l3.5 3.5'" /></svg>
            {{ r.trend }} from before
          </span>
        </span>
        <span class="mv-num" data-test="moving-num"><b>{{ r.share }}%</b><span>{{ r.count }}</span></span>
        <span :class="['mv-go', { up: open === r.id }]" aria-hidden="true">›</span>
      </button>
      <div v-if="open === r.id" class="mv-behind" role="status" data-test="moving-behind">
        <p v-for="t in r.behind" :key="t">{{ t }}</p>
        <p v-if="!r.behind.length">{{ r.count }} had a visit in these hours.</p>
      </div>
    </div>
    <p v-if="midday" class="mv-mid" data-test="moving-midday">{{ midday }}</p>
  </div>
</template>

<style scoped>
.mv p {
  margin: 0;
  overflow-wrap: anywhere;
}
.mv-note,
.mv-reason {
  padding: 12px;
  font-size: 15px;
  line-height: 1.35;
}
.mv-note {
  font-weight: 600;
}
.mv-mid {
  padding: 10px 12px;
  font-size: 13px;
  color: var(--ch-sub);
}
.mv-part,
.mv-mid,
.mv-note + .mv-reason {
  border-top: 1px solid var(--ch-line);
}
.mv-part:first-child {
  border-top: 0;
}
.mv-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 60px;
  margin: 0;
  padding: 12px;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;
}
.mv-row:active {
  background: var(--ch-soft);
}
.mv-row:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.mv-body {
  flex: 1;
  min-width: min-content;
  overflow-wrap: anywhere;
}
/* "Morning" stays in one piece however large the text is */
.mv-body b {
  overflow-wrap: normal;
}
.mv-when {
  display: inline-block;
  max-width: 100%;
}
.mv-sub,
.mv-small,
.mv-num span,
.mv-go {
  color: var(--ch-sub);
}
.mv-small {
  display: block;
  margin-top: 3px;
  font-size: 13px;
}
.mv-small svg {
  margin-right: 4px;
  vertical-align: -1px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
}
.mv-num {
  flex: 0 1 auto;
  max-width: 50%;
  text-align: right;
}
.mv-num b {
  display: block;
  font-size: 30px;
  font-weight: 800;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
  color: var(--ch-brand-ink);
}
.mv-num span {
  display: block;
  margin-top: 3px;
  font-size: 12px;
}
.mv-go {
  flex: none;
  width: max(14px, 1ch);
  font-size: 24px;
  line-height: 1;
  text-align: center;
  transform: rotate(90deg);
}
.mv-go.up {
  transform: rotate(-90deg);
}
.mv-behind {
  display: grid;
  gap: 8px;
  padding: 0 12px 12px;
  font-size: 14px;
  line-height: 1.35;
}
</style>
