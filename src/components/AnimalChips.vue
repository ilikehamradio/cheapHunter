<script setup lang="ts">
// The Season log's "Animals spotted": All, then each animal of the period shown with its visits, most first. One pick
// for the calendar, the ranges and the day below. At most two rows: the rest go behind "More", but never the one that's
// picked. The widths are measured before the screen is drawn, so nothing jumps.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import UiChip from './ui/UiChip.vue';
import { chipsThatFit } from '../lib/serverPhotos';

const props = defineProps<{ items: { group: string; name: string; visits: number }[]; all: number; picked: 'all' | string; period: string; test: string }>();
const emit = defineEmits<{ pick: [group: 'all' | string] }>();

const GAP = 8;
const chips = computed(() => [{ group: 'all', label: `All ${props.all}` }, ...props.items.map((x) => ({ group: x.group, label: `${x.name} ${x.visits}` }))]);
const box = ref<HTMLElement | null>(null);
const open = ref(false);
/** The chips shown, by place; null while measuring (all of them are there). */
const fits = ref<number[] | null>(null);
const shown = computed(() => (open.value || !fits.value ? chips.value : fits.value.map((i) => chips.value[i]).filter(Boolean)));
const hiddenCount = computed(() => (fits.value ? chips.value.length - fits.value.length : 0));

let width = 0;
async function measure() {
  fits.value = null;
  await nextTick();
  const el = box.value;
  if (!el) return;
  width = el.clientWidth;
  const ws = [...el.querySelectorAll<HTMLElement>('[data-chip]')].map((c) => c.offsetWidth);
  const more = el.querySelector<HTMLElement>('[data-more]')?.offsetWidth ?? 0;
  fits.value = chipsThatFit(ws, width, GAP, 2, more, chips.value.findIndex((c) => c.group === props.picked));
}
watch(() => [props.picked, ...chips.value.map((c) => c.label)].join('|'), () => !open.value && void measure(), { flush: 'post' });
let obs: ResizeObserver | null = null;
onMounted(() => {
  void measure();
  if (typeof ResizeObserver === 'undefined') return;
  obs = new ResizeObserver(() => box.value && box.value.clientWidth !== width && !open.value && void measure());
  if (box.value) obs.observe(box.value);
});
onBeforeUnmount(() => obs?.disconnect());
function toggle() {
  open.value = !open.value;
  if (!open.value) void measure();
}
</script>

<template>
  <div class="animals" role="group" :aria-label="`Animals spotted in ${period}`" :data-test="test">
    <span class="lbl">Animals spotted:</span>
    <div ref="box" class="chips">
      <UiChip
        v-for="c in shown"
        :key="c.group"
        :label="c.label"
        :active="picked === c.group"
        :aria-pressed="picked === c.group"
        data-chip
        :data-test="c.group === 'all' ? `${test}-all` : undefined"
        @click="emit('pick', c.group)"
      />
      <!-- there while measuring too (fits is null), so its own width counts -->
      <UiChip v-if="open || !fits || hiddenCount" :label="open ? 'Less' : 'More'" :aria-expanded="open" :aria-label="open ? 'Show fewer animals' : `Show ${hiddenCount} more animals`" data-more :data-test="`${test}-more`" @click="toggle" />
    </div>
  </div>
</template>

<style scoped>
.animals {
  margin: 12px 16px 0;
}
.lbl {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
