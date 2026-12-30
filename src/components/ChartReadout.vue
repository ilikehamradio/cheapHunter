<script setup lang="ts">
/** Under a chart: what the picked bar or square says, with ‹ and › to step (fingers are wider than bars). It keeps its height. */
defineProps<{ title?: string; says?: string; more?: string[]; hint: string; prev: boolean; next: boolean; what: string }>();
const emit = defineEmits<{ step: [k: number] }>();
</script>

<template>
  <div class="cr" data-test="readout">
    <button type="button" class="cr-go" :disabled="!prev" :aria-label="`${what} before`" data-test="readout-prev" @click="emit('step', -1)">‹</button>
    <p class="cr-words" aria-live="polite">
      <template v-if="title"><b>{{ title }}</b> {{ says }}<span v-for="m in more" :key="m" class="cr-more">{{ m }}</span></template>
      <template v-else>{{ hint }}</template>
    </p>
    <button type="button" class="cr-go" :disabled="!next" :aria-label="`${what} after`" data-test="readout-next" @click="emit('step', 1)">›</button>
  </div>
</template>

<style scoped>
.cr {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 60px;
  padding: 0 4px;
  border-top: 1px solid var(--ch-line);
}
.cr-words {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 8px 0;
  font-size: 14px;
  line-height: 1.35;
  text-align: center;
  overflow-wrap: anywhere;
}
.cr-more {
  display: block;
  font-size: 13px;
  color: var(--ch-sub);
}
.cr-go {
  flex: none;
  width: 44px;
  min-height: 44px;
  border: 0;
  border-radius: 22px;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
}
.cr-go:disabled {
  opacity: 0.3;
  cursor: default;
}
.cr-go:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
</style>
