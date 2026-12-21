<script setup lang="ts">
import MdiIcon from './MdiIcon.vue';

defineProps<{ icon: string; title: string; body?: string }>();
</script>

<template>
  <div class="empty">
    <MdiIcon :name="icon" :size="44" color="#b5b2a6" />
    <div class="title">{{ title }}</div>
    <div v-if="body" class="body">{{ body }}</div>
    <slot />
  </div>
</template>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px;
  gap: 8px;
  text-align: center;
}
.title {
  font-size: 17px;
  font-weight: 600;
}
.body {
  font-size: 14px;
  color: var(--ch-sub);
  line-height: 1.45;
}
</style>
