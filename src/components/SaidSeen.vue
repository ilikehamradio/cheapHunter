<script setup lang="ts">
/** What the forecast said against what happened, a row for each band of chances: the bar is what happened, the mark is what it said. */
import type { CalRow } from '../lib/accuracy';

const props = defineProps<{ rows: CalRow[] }>();
const max = () => Math.max(10, Math.ceil(Math.max(...props.rows.flatMap((r) => [r.said, r.seen])) / 10) * 10);
</script>

<template>
  <div class="ss" data-test="said-seen">
    <div v-for="r in rows" :key="r.range" class="ss-row">
      <span class="ss-words">Said <b>{{ r.saidText }}</b>, happened <b>{{ r.seenText }}</b></span>
      <span class="ss-n">{{ r.count }}</span>
      <span class="ss-track" aria-hidden="true"><i class="ss-bar" :style="{ width: `${(100 * r.seen) / max()}%` }" /><i class="ss-mark" :style="{ left: `${(100 * r.said) / max()}%` }" /></span>
    </div>
    <p class="ss-key" aria-hidden="true"><span><i class="ss-bar" />happened</span><span><i class="ss-mark" />it said</span></p>
  </div>
</template>

<style scoped>
.ss {
  display: grid;
  gap: 10px;
  padding: 4px 14px 12px;
  font-size: 13px;
}
.ss-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px 12px;
}
.ss-n,
.ss-key {
  color: var(--ch-sub);
}
.ss-track {
  position: relative;
  grid-column: 1 / -1;
  height: 10px;
  background: var(--ch-soft-2);
}
.ss-bar {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--ch-brand-ink);
  border-radius: 0 4px 4px 0;
}
.ss-mark {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 3px;
  background: var(--ch-ink);
  box-shadow: 0 0 0 1.5px var(--ch-card);
  transform: translateX(-50%);
}
.ss-key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  font-size: 12px;
}
.ss-key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.ss-key i {
  position: static;
  width: 14px;
  height: 10px;
  transform: none;
}
.ss-key .ss-mark {
  width: 3px;
  height: 14px;
}
</style>
