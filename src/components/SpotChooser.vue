<script setup lang="ts">
/**
 * The chooser for an ambiguous tap on the map:
 * - "Which spot?": the tap landed on several stacked spot markers (two cameras and a feeder a few meters apart).
 * - "Which one?": the tap landed where pieces of land overlap (a tax parcel inside public land), maybe with spots
 *   there too. One row per piece of land (named by its public land name or "Parcel <ID>", never who owns it: see
 *   lib/landCard.ts landChoice), then the spots.
 * A tap on a row opens that spot's or land's card. Cancel (or Android back) closes it. Taps stay on the card: none
 * reach the map below.
 */
import { computed, ref } from 'vue';
import { useDialogFocus } from '../composables/dialogFocus';
import { isLandChoice, type LandChoice } from '../lib/landCard';
import { iconFor, spotSummary, type Waypoint } from '../lib/markups';
import MdiIcon from './ui/MdiIcon.vue';

export type ChooserRow = Waypoint | LandChoice;
const props = defineProps<{ rows: ChooserRow[] }>();
const emit = defineEmits<{ pick: [row: ChooserRow]; cancel: [] }>();
const title = computed(() => (props.rows.some(isLandChoice) ? 'Which one?' : 'Which spot?'));
// the keyboard starts on the first row and Esc cancels; not a trap: the map stays usable around the card
const card = ref<HTMLElement | null>(null);
useDialogFocus(card, { onEscape: () => emit('cancel'), first: () => card.value?.querySelector<HTMLElement>('.item') });
</script>

<template>
  <div
    ref="card"
    class="map-card chooser"
    role="dialog"
    :aria-label="title"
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
      <div class="title">{{ title }}</div>
      <button type="button" class="cancel" data-test="chooser-cancel" @click="emit('cancel')">Cancel</button>
    </div>
    <div class="list">
      <template v-for="r in rows" :key="isLandChoice(r) ? `land:${r.key}` : r.id">
        <button v-if="isLandChoice(r)" class="item" :data-test="`choose-land-${r.key}`" @click="emit('pick', r)">
          <span class="ic land" :style="{ borderColor: r.color, background: `${r.color}33` }"><MdiIcon name="vector-polygon" :size="18" :color="r.color" /></span>
          <span class="txt">
            <span class="nm" :title="r.name">{{ r.name }}</span>
            <span class="ty">{{ r.kind }}</span>
          </span>
        </button>
        <button v-else class="item" :data-test="`choose-${r.id}`" @click="emit('pick', r)">
          <span class="ic" :style="{ background: r.color || iconFor(r.icon).color }"><MdiIcon :name="iconFor(r.icon).icon" :size="18" color="#fff" /></span>
          <span class="txt">
            <span class="nm" :title="r.name">{{ r.name }}</span>
            <span class="ty">{{ spotSummary(r) }}</span>
          </span>
        </button>
      </template>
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
.ic.land {
  box-sizing: border-box;
  border: 2px solid;
  border-radius: 8px;
}
.txt {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.nm {
  line-height: 1.35; /* room for g, y, p: the two-line cut hides anything below the line */
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}
.ty {
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
