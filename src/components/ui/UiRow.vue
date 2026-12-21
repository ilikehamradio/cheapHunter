<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import MdiIcon from './MdiIcon.vue';

const props = defineProps<{ label: string; value?: string | number | null; icon?: string; sub?: string; iconColor?: string; selectable?: boolean }>();
defineOptions({ inheritAttrs: false });
const attrs = useAttrs();
const clickable = computed(() => !!attrs.onClick);
const shown = computed(() => props.value !== undefined && props.value !== null && props.value !== '');
</script>

<template>
  <component :is="clickable ? 'button' : 'div'" class="row" :class="{ clickable }" v-bind="attrs">
    <MdiIcon v-if="icon" :name="icon" :size="20" :color="iconColor ?? 'var(--ch-sub)'" />
    <div class="body">
      <div class="label">{{ label }}</div>
      <div v-if="sub" class="sub">{{ sub }}</div>
    </div>
    <div v-if="shown" class="value" :class="{ selectable }">{{ value }}</div>
    <slot name="right" />
    <MdiIcon v-if="clickable && !$slots.right" name="chevron-right" :size="20" color="var(--ch-sub)" />
  </component>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 0;
  border-bottom: 1px solid var(--ch-line);
  background: none;
  width: 100%;
  text-align: left;
  font-family: inherit;
  color: var(--ch-ink);
}
.card > .row:last-child {
  border-bottom: 0;
}
.clickable:active {
  background: var(--ch-soft);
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
.value {
  font-size: 15px;
  color: var(--ch-sub);
  max-width: 55%;
  text-align: right;
  overflow-wrap: anywhere;
}
.selectable {
  user-select: text;
  -webkit-user-select: text;
}
</style>
