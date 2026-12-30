<script setup lang="ts">
/** How the forecast did at each camera (or each spot): the verdict, then a row each: the band is where the truth likely is. */
import { computed } from 'vue';
import { pct, placesLine, type Place } from '../lib/accuracyParts';

const props = defineProps<{ places: Place[]; one: 'camera' | 'spot' }>();
const FIRST = 3;
const top = computed(() => Math.max(0.1, ...props.places.flatMap((p) => [p.said, p.seen, p.high ?? 0])));
const at = (v: number) => `${(100 * v) / top.value}%`;
const scored = computed(() => props.places.filter((p) => p.error !== null && p.usual !== null));
</script>

<template>
  <div :data-test="`by-${one}`">
    <p class="in">{{ placesLine(places, one) }}</p>
    <component :is="i ? 'details' : 'div'" v-for="(part, i) in [places.slice(0, FIRST), places.slice(FIRST)].filter((x) => x.length)" :key="i">
      <summary v-if="i">{{ part.length }} more</summary>
      <ul class="list">
        <li v-for="p in part" :key="p.key" :data-test="`place-${p.key}`">
          <span class="top"><b>{{ p.name }}</b><span :class="['word', { quiet: p.tone === 'unknown' || p.tone === 'ok' }]">{{ p.words }}</span></span>
          <span class="track" aria-hidden="true">
            <i v-if="p.low !== null && p.high !== null" class="band" :style="{ left: at(p.low), width: at(p.high - p.low) }" /><i class="dot" :style="{ left: at(p.seen) }" /><i class="mark" :style="{ left: at(p.said) }" />
          </span>
          <span class="sub">Said {{ pct(p.said) }}, happened {{ pct(p.seen) }}<template v-if="p.low !== null && p.high !== null"> (likely {{ pct(p.low) }} to {{ pct(p.high) }})</template>, over {{ p.hours }}<template v-if="p.cameras > 1">, {{ p.cameras }} cameras</template></span>
        </li>
      </ul>
    </component>
    <p class="key" aria-hidden="true"><span><i class="dot" />happened</span><span><i class="band" />likely range</span><span><i class="mark" />it said</span></p>
    <details v-if="scored.length" :data-test="`by-${one}-errors`">
      <summary>Errors for each {{ one }}</summary>
      <div class="scroll" tabindex="0" role="region" :aria-label="`Errors for each ${one}`">
        <table>
          <thead><tr><th scope="col">{{ one === 'camera' ? 'Camera' : 'Spot' }}</th><th scope="col">Error</th><th scope="col">Usual</th></tr></thead>
          <tbody><tr v-for="p in scored" :key="p.key"><th scope="row">{{ p.name }}</th><td>{{ p.error!.toFixed(3) }}</td><td>{{ p.usual!.toFixed(3) }}</td></tr></tbody>
        </table>
      </div>
      <p class="in sub">Usual: guessing the season’s average. Smaller is better.</p>
    </details>
  </div>
</template>

<style scoped src="./accuracy.css"></style>
<style scoped>
tbody th {
  overflow-wrap: anywhere;
}
.track {
  position: relative;
  display: block;
  height: 10px;
  margin: 10px 6px;
  background: linear-gradient(var(--ch-line), var(--ch-line)) center / 100% 1px no-repeat;
}
.track i {
  position: absolute;
}
.band {
  height: 10px;
  background: var(--ch-brand-ink);
  border-radius: 4px;
  opacity: 0.3;
}
.dot {
  width: 10px;
  height: 10px;
  background: var(--ch-brand-ink);
  border-radius: 50%;
}
.track .dot {
  box-shadow: 0 0 0 2px var(--ch-card);
  transform: translateX(-50%);
}
.mark {
  width: 3px;
  height: 14px;
  background: var(--ch-ink);
}
.track .mark {
  top: -3px;
  height: 16px;
  box-shadow: 0 0 0 1.5px var(--ch-card);
  transform: translateX(-50%);
}
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 4px 14px 10px;
  font-size: 12px;
  color: var(--ch-sub);
}
.key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.key .band {
  width: 16px;
}
</style>
