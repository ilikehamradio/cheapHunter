<script setup lang="ts">
/**
 * "Which spot?": a tap on the map landed on several stacked spot markers (two cameras and a feeder a few meters apart).
 * Lists them (icon, name, type); a tap on one selects it. Cancel (or Android back) closes it. Taps stay on the card:
 * none reach the map below.
 */
import { iconFor, spotSummary, type Waypoint } from '../lib/markups';
import MdiIcon from './ui/MdiIcon.vue';

defineProps<{ spots: Waypoint[] }>();
const emit = defineEmits<{ pick: [w: Waypoint]; cancel: [] }>();
</script>

<template>
  <div
    class="map-card chooser"
    role="dialog"
    aria-label="Which spot?"
    data-test="spot-chooser"
    @click.stop
    @dblclick.stop
    @pointerdown.stop
    @mousedown.stop
    @touchstart.stop
    @touchend.stop
    @contextmenu.stop.prevent
  >
    <div class="head">
      <div class="title">Which spot?</div>
      <button class="cancel" data-test="chooser-cancel" @click="emit('cancel')">Cancel</button>
    </div>
    <div class="list">
      <button v-for="w in spots" :key="w.id" class="item" :data-test="`choose-${w.id}`" @click="emit('pick', w)">
        <span class="ic" :style="{ background: w.color || iconFor(w.icon).color }"><MdiIcon :name="iconFor(w.icon).icon" :size="18" color="#fff" /></span>
        <span class="txt">
          <span class="nm">{{ w.name }}</span>
          <span class="ty">{{ spotSummary(w) }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.chooser {
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px 8px;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.head .title {
  margin: 0;
}
.cancel {
  background: none;
  border: 0;
  color: var(--ch-brand-ink);
  font-weight: 600;
  font-size: 15px;
  padding: 6px 4px;
  font-family: inherit;
}
.list {
  display: flex;
  flex-direction: column;
  max-height: 40vh;
  min-height: 0; /* a card capped short (small phone): the list scrolls, the title and Cancel stay */
  overflow-y: auto;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 0;
  border: 0;
  border-top: 1px solid var(--ch-line);
  background: none;
  text-align: left;
  color: var(--ch-ink);
  font-family: inherit;
}
.ic {
  width: 32px;
  height: 32px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.txt {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.nm {
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ty {
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
