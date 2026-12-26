<script setup lang="ts">
/** A month and a day picked from two lists ("11-15"; '' for none). Nothing is typed; the day list fits the month. */
import { computed } from 'vue';
import { daysIn, MONTHS, parseMd, toMd } from '../places';

const props = defineProps<{ modelValue: string; label: string; none?: string }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();
const d = computed(() => parseMd(props.modelValue));
function month(m: number) {
  emit('update:modelValue', m ? toMd(m, Math.min(d.value?.day ?? 1, daysIn(m))) : '');
}
function day(n: number) {
  if (d.value) emit('update:modelValue', toMd(d.value.month, n));
}
</script>

<template>
  <span class="md">
    <select :aria-label="`${label}: month`" :value="d?.month ?? 0" data-test="md-month" @change="month(Number(($event.target as HTMLSelectElement).value))">
      <option :value="0">{{ none ?? 'Not set' }}</option>
      <option v-for="(m, i) in MONTHS" :key="m" :value="i + 1">{{ m.slice(0, 3) }}</option>
    </select>
    <select v-if="d" :aria-label="`${label}: day`" :value="d.day" data-test="md-day" @change="day(Number(($event.target as HTMLSelectElement).value))">
      <option v-for="n in daysIn(d.month)" :key="n" :value="n">{{ n }}</option>
    </select>
  </span>
</template>

<style scoped>
.md {
  display: inline-flex;
  gap: 8px;
}
</style>
