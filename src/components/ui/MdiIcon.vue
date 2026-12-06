<script setup lang="ts">
import { computed } from 'vue';
import { iconPath } from '../icons';

const props = withDefaults(defineProps<{ name: string; size?: number; color?: string; rotate?: number }>(), {
  size: 22,
  color: 'currentColor',
  rotate: 0,
});
const d = computed(() => iconPath(props.name));
</script>

<template>
  <svg
    class="mdi"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    aria-hidden="true"
    :style="rotate ? { transform: `rotate(${rotate}deg)` } : undefined"
  >
    <path :d="d" :fill="color" />
  </svg>
</template>

<style scoped>
.mdi {
  flex-shrink: 0;
  display: inline-block;
  vertical-align: middle;
}
</style>
