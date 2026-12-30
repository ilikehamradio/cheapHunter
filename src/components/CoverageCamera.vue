<script setup lang="ts">
/**
 * One camera on "Cameras and accuracy": its timeline, and, opened, what most likely comes next (it stopped, its card is
 * still in it…), how reliable it is, what came in, and which cameras it counts as one with.
 */
import { computed, nextTick, ref } from 'vue';
import type { Coverage } from '../lib/accuracy';
import type { VisitKind } from '../lib/forecastServer';
import CameraSpotForm from './CameraSpotForm.vue';
import CoverageLine from './CoverageLine.vue';
import UiButton from './ui/UiButton.vue';
import UiChip from './ui/UiChip.vue';
import VisitForm from './VisitForm.vue';

type Visit = { ts: Date; note: string; propertyId?: number; camera?: string; kind: VisitKind };
const props = defineProps<{ c: Coverage['cameras'][number]; property?: string; /** said under the name, when there are several */ showProperty: boolean; listed: VisitKind[]; others: { id: string; name: string; sub: string }[]; saving: boolean }>();
const emit = defineEmits<{ save: [v: Visit]; season: []; spot: [] }>();

const open = ref(false);
/** The log form, by what it starts with; and "Same spot as". Folding the camera keeps both as they were. */
const logging = ref<VisitKind | null>(null);
const spotting = ref(false);
const form = ref<InstanceType<typeof VisitForm> | null>(null);
const spotForm = ref<InstanceType<typeof CameraSpotForm> | null>(null);
const box = ref<HTMLElement | null>(null);
const spotBox = ref<HTMLElement | null>(null);
const row = ref<HTMLElement | null>(null);
const close = () => { logging.value = null; spotting.value = false; };
/** Same spot closed by its Cancel or Save: a log form open above it keeps what was typed. */
const spotDone = () => { spotting.value = false; void nextTick(() => row.value?.focus?.({ preventScroll: true })); };
/** Closed by its Cancel or Save: the keyboard goes back to this camera, not to the top of the page. */
const done = () => { logging.value = null; void nextTick(() => row.value?.focus?.({ preventScroll: true })); };
defineExpose({ dirty: () => !!form.value?.dirty() || !!spotForm.value?.dirty(), close, done, spotDone });

async function log(kind: VisitKind) {
  logging.value = kind;
  await nextTick();
  box.value?.focus?.({ preventScroll: true });
  box.value?.scrollIntoView?.({ block: 'nearest' });
}
async function spot() {
  spotting.value = true;
  await nextTick();
  spotBox.value?.focus?.({ preventScroll: true });
  spotBox.value?.scrollIntoView?.({ block: 'nearest' });
}
const LABELS: Partial<Record<VisitKind, string>> = { off: 'It stopped', awaiting: 'Card still in it', signal: 'No signal', removed: 'Took it down', moved: 'Moved it', on: 'Running again' };
const quick = computed(() => {
  const kinds: VisitKind[] = props.c.down ? ['on', 'moved', 'removed'] : ['off', 'awaiting', 'signal', 'removed', 'moved'];
  return kinds.filter((k) => (!['awaiting', 'signal'].includes(k) || props.listed.includes(k)) && !(k === 'removed' && props.c.state === 'Taken down')).map((k) => ({ k, label: LABELS[k]!, test: k === 'off' && props.c.stoppedAt ? 'cam-stopped' : `quick-${k}` }));
});
</script>

<template>
  <div class="cam" :data-test="`cam-${c.camera}`">
    <button ref="row" type="button" class="cam-row" :aria-expanded="open" data-test="cam-open" @click="open = !open">
      <span class="cam-top">
        <span class="cam-name">{{ c.name }}<small v-if="showProperty && property">{{ property }}</small></span>
        <span :class="['state', c.tone]">{{ c.state }}</span>
        <span :class="['go', { up: open }]" aria-hidden="true">›</span>
      </span>
      <CoverageLine :bars="c.bars" :marks="c.marks" :label="c.said" />
      <span class="cam-sub">{{ c.text }}<template v-if="c.covered"> · ran {{ c.covered }} of the time</template></span>
    </button>
    <div v-if="open || logging !== null || spotting" v-show="open" class="cam-more" data-test="cam-more">
      <div v-if="logging !== null" ref="box" class="form" tabindex="-1" role="group" :aria-label="`Log a change at ${c.name}`">
        <VisitForm
          ref="form"
          taken-down
          events
          :listed="listed"
          :start-kind="logging"
          :start-at="c.stoppedAt ?? undefined"
          :properties="[{ property_id: c.propertyId ?? 1, name: property ?? '' }]"
          :cameras="[{ camera: c.camera, name: c.name, property_id: c.propertyId ?? 1 }]"
          :picked="`c:${c.camera}`"
          :saving="saving"
          @save="(v) => emit('save', v)"
          @cancel="done"
        />
      </div>
      <div v-else class="acts" role="group" :aria-label="`What happened to ${c.name}?`">
        <p class="ask">{{ c.asks ? 'Do you know why it’s silent?' : 'Did something change?' }}</p>
        <UiChip v-for="q in quick" :key="q.k" :label="q.label" type="button" :data-test="q.test" @click="log(q.k)" />
        <UiChip label="Something else…" type="button" data-test="cam-log" @click="log('')" />
      </div>

      <h3>How it’s doing</h3>
      <dl data-test="cam-facts"><template v-for="[k, v] in c.facts" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>

      <details v-if="c.gaps.length" data-test="cam-gaps">
        <summary>Hours that don’t count ({{ c.gaps.length }})</summary>
        <ul><li v-for="g in c.gaps.slice(-6).reverse()" :key="g.start"><b>{{ g.label }}</b> {{ g.why }}</li></ul>
        <p v-if="c.gaps.length > 6" class="small">The newest 6 of {{ c.gaps.length }}.</p>
      </details>
      <details v-if="c.imports.length" data-test="cam-imports">
        <summary>What came in</summary>
        <ul><li v-for="(m, i) in c.imports" :key="i"><b>{{ m.when }}</b> {{ m.text }}<span v-if="m.span" class="small">, {{ m.span }}</span></li></ul>
      </details>
      <details v-if="c.events.length" data-test="cam-events">
        <summary>What you logged ({{ c.events.length }})</summary>
        <ul><li v-for="(e, i) in c.events" :key="i">{{ e }}</li></ul>
      </details>
      <details v-if="c.more.length" data-test="cam-numbers">
        <summary>More numbers</summary>
        <dl><template v-for="[k, v] in c.more" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>
      </details>

      <div v-if="spotting" ref="spotBox" class="spot" tabindex="-1" role="group" :aria-label="`Cameras at the same spot as ${c.name}`">
        <CameraSpotForm ref="spotForm" :camera="c.camera" :others="others" @saved="emit('spot')" @cancel="spotDone" />
      </div>
      <div class="foot">
        <UiButton v-if="others.length && !spotting" title="Same spot as…" kind="secondary" icon="link-variant" type="button" data-test="cam-spot" @click="spot" />
        <UiButton title="Season log" kind="secondary" icon="calendar-month-outline" type="button" data-test="cam-season" @click="emit('season')" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.cam {
  border-top: 1px solid var(--ch-line);
}
.cam-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  padding: 12px 14px;
  border: 0;
  background: none;
  color: var(--ch-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.cam-row:active {
  background: var(--ch-soft);
}
.cam-row:focus-visible,
summary:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.cam-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.cam-name {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.cam-name small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--ch-sub);
}
.state {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--ch-field);
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
}
.state.ok {
  border-color: var(--ch-brand-ink);
  color: var(--ch-brand-ink);
}
.state.wait {
  border-style: dashed;
}
.go {
  color: var(--ch-sub);
  font-size: 20px;
  line-height: 1;
}
.go.up {
  transform: rotate(90deg);
}
.cam-sub,
.small {
  font-size: 13px;
  color: var(--ch-sub);
  overflow-wrap: anywhere;
}
.cam-more {
  padding: 0 14px 14px;
  font-size: 14px;
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.ask {
  flex: 1 0 100%;
  margin: 0;
  font-weight: 600;
}
.form {
  margin: 0 -14px;
  border-block: 1px solid var(--ch-line);
  outline: none;
}
.spot {
  outline: none;
}
h3 {
  margin: 16px 0 6px;
  font-size: 14px;
}
dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
  gap: 6px 12px;
  margin: 0 0 6px;
}
dt {
  color: var(--ch-sub);
}
dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
}
ul {
  display: grid;
  gap: 6px;
  margin: 0 0 8px;
  padding: 0;
  list-style: none;
}
li {
  overflow-wrap: anywhere;
}
summary {
  box-sizing: border-box;
  min-height: 44px;
  padding: 12px 0;
  font-weight: 600;
  color: var(--ch-brand-ink);
  cursor: pointer;
}
.foot {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}
</style>
