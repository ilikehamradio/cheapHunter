<script setup lang="ts">
// One month of the Season log as a calendar, Monday first, like the server's web page: a square per day colored by
// that day's visits of the picked animal (the number at the bottom right, a quiet 0 when a camera was on; no camera mark: the count already says there are photos),
// today's date in a dark circle, the day shown outlined, striped where no photos came in for 3 days or more around it,
// and days still to come faded (not tappable). A grid for screen readers: one Tab stop, the arrow keys move between
// days, Enter or Space opens one, Page Up or Page Down change the month.
import { computed, nextTick, ref } from 'vue';
import { fmtDay, monthName, monthWeeks } from '../lib/serverPhotos';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{
  month: number;
  today: string;
  selected: string | null;
  /** The picked animal's visits by day (every animal's under All). */
  visits: Record<string, number>;
  /** Every animal's visits by day: a day with any had a camera on. */
  any: Record<string, number>;
  photos: Record<string, number>;
  covered: Record<string, number>;
  /** The picked animal inside a sentence: "doe", or "animal" for all of them. */
  animal: string;
  /** Its most visits on one day in the whole season: a color means the same in every month. */
  most: number;
  /** "photos" for keys that see them, else "visits". */
  what: 'photos' | 'visits';
  /** Days someone was at a camera (the owner's own log). */
  people?: Record<string, boolean>;
}>();
const emit = defineEmits<{ pick: [day: string]; month: [step: number] }>();

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DOW_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const weeks = computed(() => monthWeeks(props.month));
const level = (n: number) => (n ? Math.max(1, Math.min(5, Math.ceil((5 * n) / Math.max(1, props.most)))) : 0);
/** No photos for 3 days or more around it: the server counted no camera hours, and nothing came that day. */
const gap = (d: string) => props.covered[d] === 0 && !props.any[d];
/** A camera was on (or something came, so one was): the day shows its number, 0 too. */
const ran = (d: string) => props.covered[d] > 0 || !!props.any[d];
const future = (d: string) => d > props.today;
/** The one Tab stop: the day shown, else today or the month's last day so far, else its first day. */
const focusDay = computed(() => {
  const all = weeks.value.flat().filter((d): d is string => !!d);
  if (props.selected && all.includes(props.selected)) return props.selected;
  const past = all.filter((d) => !future(d));
  return past[past.length - 1] ?? all[0];
});
const focused = ref<string | null>(null);
const tabStop = computed(() => focused.value ?? focusDay.value);

function said(d: string): string {
  const n = props.visits[d] ?? 0,
    ph = props.photos[d] ?? 0,
    cov = props.covered[d];
  const head = `${fmtDay(d)}${d === props.today ? ' (today)' : ''}`;
  if (future(d)) return `${head}, still to come`;
  return `${head}, ${n} ${props.animal} visit${n === 1 ? '' : 's'}${ph ? ` · ${ph} photo${ph === 1 ? '' : 's'}` : ''}${gap(d) ? ' · no photos for 3 days or more around it' : cov && cov < 24 ? ` (camera likely on ${cov} h)` : ''}${props.people?.[d] ? ' · someone was at a camera' : ''}${d === props.selected ? ' · shown below' : ''}`;
}

const grid = ref<HTMLElement | null>(null);
function step(d: string, by: number): string {
  const [y, m, dd] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + by));
  return t.toISOString().slice(0, 10);
}
async function moveTo(d: string) {
  const el = grid.value?.querySelector<HTMLElement>(`[data-d="${d}"]`);
  if (!el || future(d)) return;
  focused.value = d;
  await nextTick();
  el.focus();
}
function key(e: KeyboardEvent, d: string) {
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    emit('month', e.key === 'PageUp' ? -1 : 1);
    return;
  }
  const by = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
  if (!by) return;
  e.preventDefault();
  void moveTo(step(d, by));
}
function pick(d: string) {
  if (future(d)) return;
  focused.value = d;
  emit('pick', d);
}
defineExpose({ focusShown: () => moveTo(tabStop.value) });
</script>

<template>
  <div ref="grid" class="cal" role="grid" :aria-label="`${monthName(month)}, ${what} by day`" data-test="calendar" @focusout="focused = null">
    <div class="row head" role="row">
      <span v-for="(d, i) in DOW" :key="d" class="dow" role="columnheader" :aria-label="DOW_LONG[i]">{{ d }}</span>
    </div>
    <div v-for="(w, wi) in weeks" :key="wi" class="row" role="row">
      <template v-for="(d, i) in w" :key="d ?? `x${wi}-${i}`">
        <span v-if="!d" class="out" role="gridcell" />
        <button
          v-else
          type="button"
          role="gridcell"
          class="cd"
          :class="[future(d) ? 'fut' : gap(d) ? 'gap' : `q${level(visits[d] ?? 0)}`, { sel: d === selected, now: d === today }]"
          :data-d="d"
          :tabindex="d === tabStop ? 0 : -1"
          :aria-selected="future(d) ? undefined : d === selected"
          :aria-disabled="future(d) ? 'true' : undefined"
          :aria-label="said(d)"
          @click="pick(d)"
          @keydown="key($event, d)"
        >
          <span class="dn">{{ Number(d.slice(8)) }}</span>
          <MdiIcon v-if="people?.[d]" class="pp" name="walk" :size="15" data-test="cal-people" />
          <span v-if="visits[d]" class="cn">{{ visits[d] }}</span>
          <span v-else-if="!future(d) && ran(d)" class="cn zero">0</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cal {
  --q0: var(--ch-soft);
  --q1: #2f6fcf;
  --q2: #9fd0f0;
  --q3: #f7d443;
  --q4: #f58533;
  --q5: #c9281c;
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 8px 12px 0;
  container-type: inline-size;
}
.row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 3px;
}
.dow {
  text-align: center;
  font-size: 12px;
  color: var(--ch-sub);
}
@container (max-width: 24ch) {
  .dow {
    font-size: 0.62em;
  }
}
.out {
  min-height: 48px;
}
.cd {
  position: relative;
  /* taller with large text, so the date and the count never sit on each other */
  min-height: max(48px, 5ch);
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 8px;
  font: inherit;
  color: var(--ch-ink);
  background: var(--q0);
  cursor: pointer;
}
.cd:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: 1px;
}
.q1 {
  background: var(--q1);
  color: #fff;
}
.q2 {
  background: var(--q2);
  color: #111;
}
.q3 {
  background: var(--q3);
  color: #111;
}
.q4 {
  background: var(--q4);
  color: #111;
}
.q5 {
  background: var(--q5);
  color: #fff;
}
.gap {
  background: repeating-linear-gradient(45deg, var(--ch-soft-2), var(--ch-soft-2) 4px, transparent 4px, transparent 8px);
  box-shadow: inset 0 0 0 1px var(--ch-line);
}
.fut {
  background: transparent;
  opacity: 0.4;
  cursor: default;
}
.sel {
  box-shadow: 0 0 0 2px var(--ch-card), 0 0 0 5px var(--ch-ink);
  z-index: 1;
}
.dn {
  position: absolute;
  top: 3px;
  left: 4px;
  font-size: 12px;
  line-height: 1.5;
  min-width: 18px;
  text-align: center;
}
.now .dn {
  border-radius: 999px;
  background: var(--ch-ink);
  color: var(--ch-card);
  font-weight: 700;
  padding: 0 3px;
}
.pp {
  position: absolute;
  top: 4px;
  right: 3px;
}
.cn {
  position: absolute;
  right: 5px;
  bottom: 3px;
  font-size: 14px;
  font-weight: 700;
}
.zero {
  font-weight: 400;
  color: var(--ch-sub);
}
/* 7 squares of about 44 px across on a 320 px phone */
@media (max-width: 360px) {
  .cal {
    margin: 8px 4px 0;
    gap: 2px;
  }
  .row {
    gap: 1px;
  }
  .dn {
    left: 2px;
  }
  .cn {
    right: 3px;
    font-size: 13px;
  }
}
</style>
