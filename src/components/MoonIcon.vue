<script setup lang="ts">
/** The moon as it looks (north of the equator) at one of the server's eight phases; nothing for a phase it doesn't know. */
import { computed } from 'vue';
import { moonShape } from '../lib/deerTimes';

const props = defineProps<{ phase: string | null }>();
const lit = computed(() => moonShape(props.phase));
</script>

<template>
  <svg v-if="lit !== null" class="mi" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" data-test="moon-icon">
    <circle cx="6" cy="6" r="5" class="mi-dark" />
    <path v-if="lit" :d="lit" class="mi-lit" />
  </svg>
</template>

<style scoped>
.mi {
  flex: none;
}
.mi-dark {
  fill: none;
  stroke: var(--ch-sub);
  stroke-width: 1;
}
.mi-lit {
  fill: var(--ch-star);
}
</style>
