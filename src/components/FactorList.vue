<script setup lang="ts">
/** "What was tested": each thing the forecast tried by itself, the verdict first and the numbers folded. */
import { computed } from 'vue';
import { factorsLine, type Factor } from '../lib/accuracyParts';

const props = defineProps<{ factors: Factor[]; weather: string | null }>();
const tried = computed(() => props.factors.filter((f) => f.verdict !== 'no_data'));
const waiting = computed(() => props.factors.filter((f) => f.verdict === 'no_data'));
const helping = computed(() => tried.value.filter((f) => f.verdict === 'helps' || f.inUse));
const others = computed(() => tried.value.filter((f) => !helping.value.includes(f)));
</script>

<template>
  <div data-test="factors">
    <p class="in">{{ factorsLine(factors) }}</p>
    <component :is="i ? 'details' : 'div'" v-for="(part, i) in [helping, others]" v-show="part.length" :key="i">
      <summary v-if="i">Tried, not in use ({{ part.length }})</summary>
      <ul class="list">
        <li v-for="f in part" :key="f.key" :data-test="`factor-${f.key}`">
          <span class="top"><b>{{ f.name }}</b><span :class="['word', f.verdict === 'helps' ? 'good' : 'quiet']">{{ f.word }}</span></span>
          <span class="sub">{{ [f.inUse ? 'In use' : 'Not in use', f.much].filter(Boolean).join(' · ') }}</span>
        </li>
      </ul>
    </component>
    <p v-if="waiting.length" class="in sub" data-test="factors-waiting">Not enough to test yet: {{ waiting.map((f) => f.name).join(', ') }}.</p>
    <details v-if="tried.length || weather" data-test="factors-more">
      <summary>How each one was tested</summary>
      <p class="in sub">Each one by itself: the same weeks predicted with it and without it, always from earlier weeks only.</p>
      <p v-if="weather" class="in sub" data-test="weather-tested">{{ weather }}</p>
      <ul class="list">
        <li v-for="f in tried" :key="f.key"><b>{{ f.name }}</b><span v-if="f.text" class="sub line">{{ f.text }}</span><span v-if="f.weeks" class="sub line">Better with it in {{ f.weeks }} weeks.</span></li>
      </ul>
    </details>
  </div>
</template>

<style scoped src="./accuracy.css"></style>
<style scoped>
.line {
  display: block;
}
.list > li {
  font-size: 14px;
}
</style>
