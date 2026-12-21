<script setup lang="ts">
defineProps<{ title?: string }>();
</script>

<template>
  <section class="section">
    <div v-if="title || $slots.right" class="head">
      <h2>{{ title }}</h2>
      <slot name="right" />
    </div>
    <div class="card"><slot /></div>
  </section>
</template>

<style scoped>
.section {
  margin: 18px 16px 0;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0 0 6px 4px;
}
h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
  letter-spacing: 0.6px;
}
.card {
  background: var(--ch-card);
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--ch-line);
}
</style>
