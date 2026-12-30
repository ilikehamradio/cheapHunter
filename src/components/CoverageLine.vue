<script setup lang="ts">
/** One timeline: solid where a camera ran, hatched where it was logged as off, empty where it isn't known; a mark for each change. */
import type { Bar, Mark } from '../lib/accuracy';

defineProps<{ bars: Bar[]; marks: Mark[]; label: string }>();
</script>

<template>
  <span class="cl" role="img" :aria-label="label">
    <i v-for="(b, i) in bars" :key="i" :class="['cl-bar', { off: b.off }]" :style="{ left: `${b.left}%`, width: `${b.width}%` }" />
    <i v-for="(m, i) in marks" :key="`m${i}`" class="cl-mark" :style="{ left: `${m.left}%` }" :title="m.label" data-test="cov-mark" />
  </span>
</template>

<style scoped>
.cl {
  position: relative;
  display: block;
  height: 14px;
  overflow: visible;
  background: var(--ch-soft-2);
}
.cl-bar {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--ch-brand-ink);
}
.cl-bar.off {
  background: repeating-linear-gradient(135deg, var(--ch-card) 0 4px, var(--ch-sub) 4px 6px);
}
.cl-mark {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 3px;
  background: var(--ch-ink);
  box-shadow: 0 0 0 1.5px var(--ch-card);
  transform: translateX(-50%);
}
</style>
