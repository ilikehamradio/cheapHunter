<script setup lang="ts">
import { computed } from 'vue';
import { useHeading } from '../composables/useMyLocation';
import { formatDistance, formatYards } from '../lib/geo';
import { formatEta, navState, TRAVEL_MODES, turnHint, type NavTarget } from '../lib/navigation';
import { settings } from '../lib/settings';
import MdiIcon from './ui/MdiIcon.vue';

/** Live guidance: distance, bearing, turn arrow, ETA; "Arrived" near the target. */
const props = defineProps<{ me: [number, number] | null; target: NavTarget }>();
defineEmits<{ stop: [] }>();
const heading = useHeading();
const mode = computed(() => TRAVEL_MODES[props.target.mode]);
const s = computed(() => (props.me ? navState(props.me, props.target, heading.value) : null));
const distance = computed(() =>
  !s.value ? '' : props.target.mode === 'walk' && s.value.distanceM < 1600 ? formatYards(s.value.distanceM) : formatDistance(s.value.distanceM, settings.units),
);
const hint = computed(() => (s.value ? turnHint(s.value.relative) : null));
</script>

<template>
  <div v-if="!s" class="banner">
    <MdiIcon :name="mode.icon" color="#fff" />
    <div class="big wait">Waiting for GPS… → {{ target.name }}</div>
  </div>
  <div v-else-if="s.arrived" class="banner arrived">
    <MdiIcon name="flag-checkered" :size="26" color="#fff" />
    <div style="flex: 1; min-width: 0">
      <div class="big">Arrived</div>
      <div class="sub">{{ target.name }}</div>
    </div>
    <button class="done" @click="$emit('stop')">Done</button>
  </div>
  <div v-else class="banner">
    <div class="arrow-box">
      <!-- points toward the target relative to the phone; without a compass it shows the compass bearing -->
      <MdiIcon name="arrow-up-bold" :size="44" color="#fff" :rotate="s.relative ?? s.bearing" />
    </div>
    <div style="flex: 1; min-width: 0">
      <div class="big">{{ distance }}</div>
      <div class="sub">{{ s.cardinal }} {{ Math.round(s.bearing) }}°{{ hint ? ` · ${hint}` : '' }} · ~{{ formatEta(s.etaMin) }}</div>
      <div class="sub"><MdiIcon :name="mode.icon" :size="13" color="#ffe0b2" /> {{ target.name }}</div>
    </div>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: 14px;
  background: #ff6d00;
  border-radius: 16px;
  padding: 14px 16px;
  align-self: stretch;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
  color: #fff;
  pointer-events: auto;
}
.arrived {
  background: #2e7d32;
}
.arrow-box {
  width: 60px;
  height: 60px;
  border-radius: 30px;
  background: rgba(0, 0, 0, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.big {
  font-size: 30px;
  font-weight: 800;
}
.wait {
  font-size: 20px;
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sub {
  color: #fff3e0;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.done {
  background: #fff;
  border-radius: 10px;
  padding: 8px 14px;
  border: 0;
  font-weight: 700;
  color: var(--ch-ink);
}
</style>
