<script setup lang="ts">
/**
 * One day of the forecast's 7-day grid, opened from its row: the day's hours as finger-sized blocks (at least
 * 48 px), three to a row, each with its hour, its word (quiet, usual, busy, best: the grid's colors) and its chance,
 * or "not enough data" when the server has no percentage for it yet. The shooting-light hours come first; the rest
 * (night and the edges of the day) are one tap away under them. A tap on a block shows that hour in plain words right
 * under its row (the same words as the grid's squares); a tap on it again, or its ✕, closes them. ‹ and › go to the
 * day before and after; ✕ Close goes back to the 7 days (so does Android Back, which the screen hands to `close`).
 */
import { computed, ref, watch } from 'vue';
import { HEAT_WORDS, type DayRow } from '../lib/forecastServer';
import { qOfRatio } from '../lib/plainWords';

type Hour = DayRow['hours'][number];
const props = withDefaults(defineProps<{
  day: DayRow;
  /** "Today · Fri, Dec 25" */
  title: string;
  /** The day before and after ("Thu 24"), null at either end of the week. */
  prevLabel: string | null;
  nextLabel: string | null;
  /** The picked hour (0-23) on this day, or null. */
  picked: number | null;
  /** The best sit's hours ("2026-12-25T07"), outlined. */
  go: string[];
  /** An hour in plain words: the same as the grid's square says. */
  says: (h: Hour) => string;
  /** An hour's block colors (the grid's color, and ink that reads on it). */
  colors: (h: Hour) => { bg: string; fg: string };
  /** Whether an hour is in shooting light (the server's weather says so; unknown counts as yes). */
  live: (h: Hour) => boolean;
  /** The animal's usual hour, for a word when the server sends no color (older servers). */
  usual?: number;
  /** Whether the server's percentages may show (show_pct); if not, how the hour compares with usual instead. */
  showPct?: boolean;
  /** The day's % with what its margin means, and the count behind it ("Deer came 7–9 AM on 7 of the last 28 days…"). */
  basis?: string | null;
  /** The best window in the day's other half ("Evening, 3:30–5:30 PM: 5%, give or take 8%"). */
  other?: string | null;
}>(), { showPct: true, usual: undefined, basis: null, other: null });
const emit = defineEmits<{ close: []; prev: []; next: []; pick: [hour: number | null] }>();

const hourKey = (ts?: string) => (ts ? ts.slice(0, 13) : '');
const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const QWORD = ['', 'quiet', 'quiet', 'usual', 'busy', 'best'];
function word(h: Hour): string {
  if (typeof h.q === 'number') return QWORD[h.q] ?? '';
  if (h.heat) return HEAT_WORDS[h.heat];
  return props.usual && props.usual > 0 && typeof h.p === 'number' ? QWORD[qOfRatio(h.p / props.usual)] : '';
}
/**
 * The chance as shown: never "0%" or "100%" (a rough guess). While the server hasn't found its percentages reliable
 * (show_pct false, or p null), how the hour compares with usual instead ("3 times usual"); nothing at all: says so.
 */
const chance = (h: Hour) => {
  if (props.showPct !== false && typeof h.p === 'number' && Number.isFinite(h.p)) return `${Math.max(1, Math.min(99, Math.round(100 * h.p)))}%`;
  const r = typeof h.ratio === 'number' ? h.ratio : props.usual && typeof h.p === 'number' ? h.p / props.usual : null;
  if (r === null || !Number.isFinite(r)) return 'not enough data';
  return r >= 1.75 ? `${Math.round(r)} times usual` : r >= 1.15 ? 'above usual' : r > 0.87 ? 'about usual' : r >= 0.35 ? 'below usual' : 'well below usual';
};

const blocks = computed(() =>
  [...props.day.hours]
    .sort((a, b) => a.hour - b.hour)
    .map((h) => ({ h, key: hourKey(h.ts), clock: clock(h.hour), word: word(h), chance: chance(h), live: props.live(h), ...props.colors(h) })),
);
const lit = computed(() => blocks.value.filter((b) => b.live));
const dark = computed(() => blocks.value.filter((b) => !b.live));
/** The night hours are folded under the shooting-light ones; a picked night hour (a best sit at night) opens them. */
const showDark = ref(false);
watch(
  () => props.picked,
  (p) => {
    if (p !== null && dark.value.some((b) => b.h.hour === p)) showDark.value = true;
  },
  { immediate: true },
);
/** Three to a row, so an hour's words can open right under its own row. */
const rows = (list: typeof blocks.value) => Array.from({ length: Math.ceil(list.length / 3) }, (_, i) => list.slice(i * 3, i * 3 + 3));
const sections = computed(() => [
  { id: 'lit', title: dark.value.length && lit.value.length ? 'Shooting light' : '', rows: rows(lit.value), shown: true },
  { id: 'dark', title: lit.value.length ? 'Outside shooting light' : '', rows: rows(dark.value), shown: showDark.value || !lit.value.length },
]);
const pickedSays = computed(() => {
  const b = props.picked === null ? undefined : blocks.value.find((x) => x.h.hour === props.picked);
  return b ? props.says(b.h) : null;
});
const tap = (hour: number) => emit('pick', props.picked === hour ? null : hour);
</script>

<template>
  <div class="dayp" role="region" :aria-label="`Hours on ${title}`" data-test="day-panel">
    <div class="dayp-top">
      <h3 class="dayp-title" data-test="day-title">{{ title }}</h3>
      <button type="button" class="dayp-btn dayp-close" aria-label="Close, back to the 7 days" data-test="day-close" @click="emit('close')">✕ Close</button>
    </div>
    <div class="dayp-nav">
      <button type="button" class="dayp-btn" :disabled="!prevLabel" :aria-label="prevLabel ? `Day before: ${prevLabel}` : 'No day before'" data-test="day-prev" @click="emit('prev')">
        ‹ {{ prevLabel ?? 'Prev' }}
      </button>
      <button type="button" class="dayp-btn" :disabled="!nextLabel" :aria-label="nextLabel ? `Day after: ${nextLabel}` : 'No day after'" data-test="day-next" @click="emit('next')">
        {{ nextLabel ?? 'Next' }} ›
      </button>
    </div>
    <p v-if="basis" class="dayp-basis" data-test="day-basis">{{ basis }}</p>
    <p v-if="other" class="dayp-basis" data-test="day-other">{{ other }}</p>
    <template v-for="s in sections" :key="s.id">
      <template v-if="s.rows.length">
        <h4 v-if="s.title && s.shown" class="dayp-sub">{{ s.title }}</h4>
        <button v-if="s.id === 'dark' && !s.shown" type="button" class="dayp-btn dayp-more" data-test="day-night" :aria-expanded="false" @click="showDark = true">
          Show {{ dark.length }} hours outside shooting light ▾
        </button>
        <template v-if="s.shown">
          <template v-for="(r, i) in s.rows" :key="`${s.id}${i}`">
            <div class="dayp-row">
              <button
                v-for="b in r"
                :key="b.h.hour"
                type="button"
                class="hb"
                :class="{ past: b.h.past, picked: picked === b.h.hour, go: go.includes(b.key) }"
                :style="{ background: b.bg, color: b.fg }"
                :data-ts="b.key || undefined"
                :aria-label="says(b.h)"
                :aria-pressed="picked === b.h.hour"
                data-test="hour-block"
                @click="tap(b.h.hour)"
              >
                <span class="hb-h">{{ b.clock }}</span>
                <span v-if="b.word" class="hb-w">{{ b.word }}</span>
                <span class="hb-p" :class="{ nd: b.chance === 'not enough data' }">{{ b.chance }}</span>
              </button>
            </div>
            <div v-if="pickedSays && r.some((b) => b.h.hour === picked)" class="dayp-says" role="status" data-test="hour-says">
              <span>{{ pickedSays }}</span>
              <button type="button" class="dayp-x" aria-label="Close the hour" data-test="hour-says-close" @click="emit('pick', null)">✕</button>
            </div>
          </template>
        </template>
      </template>
    </template>
    <button v-if="dark.length && lit.length && showDark" type="button" class="dayp-btn dayp-more" :aria-expanded="true" @click="showDark = false">Hide the hours outside shooting light ▴</button>
  </div>
</template>

<style scoped>
.dayp-basis {
  margin: 10px 0;
  font-size: 14px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.dayp {
  padding: 4px 12px 12px;
}
.dayp-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dayp-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.dayp-btn {
  min-height: 48px;
  padding: 0 14px;
  border: 1.5px solid var(--ch-line);
  border-radius: 24px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
}
.dayp-btn:active:not(:disabled) {
  background: var(--ch-control);
}
.dayp-btn:disabled {
  opacity: 0.4;
}
.dayp-close {
  flex: none;
}
.dayp-nav {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 8px 0 4px;
}
.dayp-nav .dayp-btn {
  flex: 1;
  max-width: 50%;
}
.dayp-sub {
  margin: 12px 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-sub);
}
.dayp-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 6px;
}
/* an hour: at least 48 px each way, its hour, word and chance stacked */
.hb {
  min-height: 72px;
  min-width: 48px;
  padding: 6px 4px;
  border: 0;
  border-radius: 10px;
  font: inherit;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  line-height: 1.15;
  text-align: center;
}
.hb:active {
  filter: brightness(0.85);
}
.hb-h {
  font-size: 15px;
  font-weight: 700;
}
.hb-w {
  font-size: 13px;
  font-weight: 600;
}
.hb-p {
  font-size: 15px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.hb-p.nd {
  font-size: 11px;
  font-weight: 600;
}
.hb.picked {
  outline: 3px solid var(--ch-ink);
  outline-offset: 2px;
}
/* the best sit picked from its card: its two hours, outlined thick in ink with a white ring inside */
.hb.go {
  outline: 3px solid var(--ch-ink);
  outline-offset: 0;
  box-shadow: inset 0 0 0 2px #fff;
}
.hb.past {
  opacity: 0.35;
  filter: grayscale(1);
}
.dayp-more {
  display: block;
  width: 100%;
  margin-top: 10px;
}
.dayp-says {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 6px;
  padding: 8px 4px 8px 12px;
  border-radius: 10px;
  background: #222;
  color: #fff;
  font-size: 15px;
  font-weight: 600;
}
.dayp-x {
  flex: none;
  margin-left: auto;
  min-width: 44px;
  min-height: 44px;
  margin-top: -6px;
  margin-bottom: -6px;
  border: 0;
  background: none;
  color: #fff;
  font-size: 18px;
}
</style>
