<script setup lang="ts">
/**
 * The server shell's best-sit card: the app's own BestSitCard (one implementation), always in the chosen look B
 * (the whole card is one button with a ›, no "See … ›" button). Every prop and the select event pass straight through.
 */
import BestSitCard from '../../components/BestSitCard.vue';

defineOptions({ inheritAttrs: false });
</script>

<template>
  <BestSitCard v-bind="$attrs as any" chevron />
</template>
