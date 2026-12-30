<script setup lang="ts">
/** A chart's numbers as a table, made only when it's opened (a long season has hundreds of rows). */
import { ref } from 'vue';

defineProps<{ title: string; head: string[]; rows: { key: string; cells: string[] }[] }>();
const open = ref(false);
</script>

<template>
  <details class="cn" data-test="numbers" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary>{{ title }}</summary>
    <div v-if="open" class="cn-box" tabindex="0" role="region" :aria-label="title">
      <table>
        <thead><tr><th v-for="h in head" :key="h" scope="col">{{ h }}</th></tr></thead>
        <tbody><tr v-for="r in rows" :key="r.key"><component :is="i ? 'td' : 'th'" v-for="(c, i) in r.cells" :key="i" :scope="i ? undefined : 'row'">{{ c }}</component></tr></tbody>
      </table>
    </div>
  </details>
</template>

<style scoped>
.cn {
  border-top: 1px solid var(--ch-line);
}
summary {
  min-height: 44px;
  padding: 12px 14px;
  box-sizing: border-box;
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-brand-ink);
  cursor: pointer;
}
summary:focus-visible,
.cn-box:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.cn-box {
  max-height: 420px;
  overflow: auto;
  padding: 0 14px 12px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 6px 0 6px 10px;
  border-bottom: 1px solid var(--ch-line);
  text-align: right;
}
th:first-child {
  padding-left: 0;
  text-align: left;
  white-space: nowrap;
}
th {
  font-weight: 400;
  color: var(--ch-sub);
}
</style>
