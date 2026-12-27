<script setup lang="ts">
/**
 * One setting in the server shell: what it is and one plain line on the left, its control (a switch or a drop-down)
 * in a right-hand column, with a small spinner beside it while it saves. Nothing blocks the screen.
 */
defineProps<{ label: string; sub?: string; busy?: boolean; tappable?: boolean }>();
defineEmits<{ tap: [] }>();
</script>

<template>
  <div class="srow" :class="{ tappable }" @click="tappable && $emit('tap')">
    <div class="body">
      <div class="label">{{ label }}</div>
      <div v-if="sub" class="sub">{{ sub }}</div>
    </div>
    <span v-if="busy" class="spin" role="status" aria-label="Saving" />
    <div class="ctl"><slot /></div>
  </div>
</template>

<style scoped>
.srow {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
  color: var(--ch-ink);
  min-width: 0;
}
.tappable {
  cursor: pointer;
}
.body {
  flex: 1;
  min-width: 0;
}
.label {
  font-size: 15px;
}
.sub {
  font-size: 12px;
  color: var(--ch-sub);
  margin-top: 2px;
}
.ctl {
  flex: none;
  display: flex;
  align-items: center;
}
.ctl :deep(select) {
  max-width: 44vw;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
}
.spin {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--ch-line);
  border-top-color: var(--ch-brand);
  animation: srow-spin 0.8s linear infinite;
}
@keyframes srow-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
