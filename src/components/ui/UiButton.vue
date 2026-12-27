<script setup lang="ts">
import MdiIcon from './MdiIcon.vue';

withDefaults(
  defineProps<{ title: string; icon?: string; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; loading?: boolean }>(),
  { kind: 'primary' },
);
defineEmits<{ click: [] }>();
</script>

<template>
  <button class="ui-btn" :class="kind" :disabled="disabled || loading" @click="$emit('click')">
    <span v-if="loading" class="spinner" />
    <MdiIcon v-else-if="icon" :name="icon" :size="18" />
    <span>{{ title }}</span>
  </button>
</template>

<style scoped>
.ui-btn {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  border-radius: 10px;
  border: 0;
  font-size: 15px;
  font-weight: 600;
  font-family: inherit;
  min-height: 46px;
}
.ui-btn:active {
  opacity: 0.8;
}
.ui-btn:disabled {
  opacity: 0.45;
}
.primary {
  background: var(--ch-brand);
  color: #fff;
}
/* one red in light and dark: white on the lighter dark-mode red is only 3.6:1 */
.danger {
  background: #c62828;
  color: #fff;
}
.secondary {
  background: var(--ch-control);
  color: var(--ch-ink);
}
.ghost {
  background: transparent;
  color: var(--ch-ink);
}
.spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
