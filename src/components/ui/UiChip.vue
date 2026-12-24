<script setup lang="ts">
defineProps<{ label: string; active?: boolean; color?: string }>();
defineEmits<{ click: [] }>();
</script>

<template>
  <button
    class="chip"
    :class="{ active }"
    :style="active ? { background: color ?? 'var(--ch-brand-ink)', borderColor: color ?? 'var(--ch-brand-ink)' } : undefined"
    @click="$emit('click')"
  >
    {{ label }}
  </button>
</template>

<style scoped>
.chip {
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 22px;
  border: 1px solid var(--ch-line);
  background: var(--ch-card);
  font-size: 13px;
  font-weight: 500;
  color: var(--ch-ink);
  font-family: inherit;
}
.active {
  color: #fff;
}
</style>
