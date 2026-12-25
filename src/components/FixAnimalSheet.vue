<script setup lang="ts">
// "Wrong animal?": a card in the page (under the Season log card, under the photo in the viewer, or under a recent
// visit), never a pop-up over it: big buttons for what it really is, an optional "How many at once?", and ✕ Close.
// Saving says plainly that the server learns from it, with Undo. The same words and order as the server's web page
// (webapp/fixanimal.js): the server sends the picker. Admin only (canFixAnimals); a server older than the feature
// gets a note that it needs an update instead of the buttons.
import { computed, onMounted, ref } from 'vue';
import MdiIcon from './ui/MdiIcon.vue';
import { explainError } from '../lib/forecastServer';
import { FixNeedsUpdate, getFixChoices, saveFix, undoFix, type Correction, type FixChoice, type FixTarget } from '../lib/fixAnimal';

const props = withDefaults(
  defineProps<{
    target: FixTarget;
    /** The label it shows now (its button is marked "now"); null for "All deer". */
    from?: string | null;
    /** "Probably raccoon · 1:28 AM". */
    was?: string;
    /** How many it counted at once. */
    most?: number;
    /** "This visit" or "This photo". */
    what?: string;
    /** Dark style, inside the photo viewer. */
    dark?: boolean;
    /** A correction already made here (the screen was drawn again): shown with Undo. */
    result?: Correction | null;
    /** The kinds in a card of several ("Buck + Doe": ["buck", "doe"]): asks which one is wrong, or the whole visit. */
    kinds?: string[] | null;
  }>(),
  { from: null, was: '', most: 1, what: 'This photo', dark: false, result: null, kinds: null },
);
const emit = defineEmits<{ close: []; saved: [c: Correction]; undone: [c: Correction] }>();

const choices = ref<FixChoice[] | null>(null);
const old = ref(false);
const err = ref<string | null>(null);
const busy = ref<string | null>(null);
const done = ref<Correction | null>(props.result);
const count = ref(Math.max(1, props.most || 1));
/** Which kind of a several-kinds card is wrong (null: the whole visit). Picking Buck fixes only the buck in it. */
const kind = ref<string | null>(null);
const several = computed(() => (props.kinds && props.kinds.length > 1 ? props.kinds : null));
const nameOf = (k: string) => choices.value?.find((c) => c.label === k)?.name ?? k.charAt(0).toUpperCase() + k.slice(1);
const nowFrom = computed(() => kind.value ?? props.from);
const nowMost = computed(() => (kind.value ? 1 : Math.max(1, props.most || 1)));
const nowTarget = computed<FixTarget>(() => {
  if (!kind.value) return props.target;
  const t = props.target;
  return 'card' in t ? { card: { ...t.card, group: kind.value } } : { ...t, from: kind.value };
});
const nowWhat = computed(() => (kind.value ? `The ${nameOf(kind.value).toLowerCase()} in this visit` : props.what));
function pickKind(k: string | null) {
  kind.value = k;
  count.value = nowMost.value;
}

onMounted(async () => {
  if (done.value) return;
  try {
    choices.value = await getFixChoices();
  } catch (e) {
    if (e instanceof FixNeedsUpdate) old.value = true;
    else err.value = explainError(e);
  }
});

async function pick(c: FixChoice) {
  if (busy.value) return;
  busy.value = c.label;
  err.value = null;
  try {
    const n = count.value !== nowMost.value && c.group !== 'none' && c.group !== 'people' ? count.value : undefined;
    done.value = await saveFix(nowTarget.value, c.label, n);
    emit('saved', done.value);
  } catch (e) {
    err.value = e instanceof FixNeedsUpdate ? e.message : explainError(e);
  } finally {
    busy.value = null;
  }
}
async function undo() {
  if (!done.value || busy.value) return;
  busy.value = 'undo';
  err.value = null;
  try {
    done.value = await undoFix(done.value.correction_id);
    emit('undone', done.value);
  } catch (e) {
    err.value = explainError(e);
  } finally {
    busy.value = null;
  }
}
const counts = () => Array.from({ length: Math.max(6, nowMost.value) }, (_, i) => i + 1);
</script>

<template>
  <section class="fix" :class="{ dark }" role="region" aria-label="Fix a wrong animal" data-test="fix-sheet" @click.stop>
    <div class="head">
      <h3>{{ done ? (done.undone ? 'Undone' : 'Fixed') : 'What is it really?' }}</h3>
      <button type="button" class="x" data-test="fix-close" aria-label="Close, keep it as it is" @click="emit('close')">
        <MdiIcon name="close" :size="18" /> Close
      </button>
    </div>
    <template v-if="done">
      <p class="msg" role="status" data-test="fix-done">{{ done.message }}</p>
      <button v-if="!done.undone" type="button" class="undo" data-test="fix-undo" :disabled="busy === 'undo'" @click="undo">
        {{ busy === 'undo' ? 'Undoing…' : 'Undo' }}
      </button>
    </template>
    <p v-else-if="old" class="msg" data-test="fix-old">
      Fixing a wrong animal needs a newer CheapHunter Forecast server. Update the server (its Settings → Updates), then try again.
    </p>
    <template v-else>
      <p v-if="was" class="was">It says: {{ was }}</p>
      <div v-if="several" class="which" role="group" aria-label="Which one is wrong?" data-test="fix-which">
        <span class="muted">Which one is wrong?</span>
        <button v-for="k in several" :key="k" type="button" class="chip" :aria-pressed="kind === k" :data-kind="k" @click="pickKind(k)">
          {{ nameOf(k) }}
        </button>
        <button type="button" class="chip" :aria-pressed="!kind" data-kind="" @click="pickKind(null)">The whole visit</button>
      </div>
      <div v-if="!choices && !err" class="muted pad">Loading…</div>
      <div v-if="choices" class="grid" role="group" aria-label="What it really is" data-test="fix-choices">
        <button
          v-for="c in choices"
          :key="c.label"
          type="button"
          class="pick"
          :class="{ deer: c.group === 'deer' }"
          :data-label="c.label"
          :disabled="c.label === nowFrom || !!busy"
          :aria-busy="busy === c.label"
          @click="pick(c)"
        >
          {{ c.name }}<small v-if="c.label === nowFrom"> (now)</small>
        </button>
      </div>
      <label v-if="choices" class="count">
        How many at once?
        <select v-model.number="count" data-test="fix-count">
          <option v-for="n in counts()" :key="n" :value="n">{{ n }}</option>
        </select>
        <span v-if="nowMost > 1" class="muted">It counted {{ nowMost }}. Change it if that was wrong.</span>
      </label>
      <p class="muted note">
        Pick what it really is. {{ nowWhat }} will count as that right away, and the server learns from it: photos that look like it get checked
        again. You can undo it.
      </p>
    </template>
    <p v-if="err" class="err" role="alert" data-test="fix-error">{{ err }}</p>
  </section>
</template>

<style scoped>
.fix {
  grid-column: 1 / -1;
  background: var(--ch-card);
  color: var(--ch-ink);
  border: 2px solid var(--ch-brand);
  border-radius: 12px;
  padding: 12px;
  text-align: left;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
h3 {
  margin: 0;
  font-size: 17px;
}
.x {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-weight: 600;
}
.was {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--ch-sub);
  overflow-wrap: anywhere;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(128px, calc(50% - 4px)), 1fr));
  gap: 8px;
  margin: 10px 0;
}
.pick {
  min-height: 52px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 16px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.pick.deer {
  border: 2px solid var(--ch-line);
}
.pick:disabled {
  opacity: 0.5;
}
.pick small {
  font-weight: 400;
}
.which {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin: 8px 0 0;
}
.which > span {
  width: 100%;
  font-size: 14px;
}
.chip {
  min-height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 15px;
}
.chip[aria-pressed='true'] {
  border: 2px solid var(--ch-brand);
  font-weight: 600;
}
.count {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: 14px;
}
.count select {
  min-height: 44px;
  min-width: 64px;
  font: inherit;
  border-radius: 8px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
}
.note {
  font-size: 13px;
  margin: 8px 0 0;
}
.msg {
  margin: 10px 0;
  font-size: 15px;
}
.undo {
  min-height: 46px;
  padding: 0 18px;
  border-radius: 10px;
  border: 0;
  background: var(--ch-brand);
  color: #fff;
  font: inherit;
  font-weight: 600;
}
.err {
  color: var(--ch-danger);
  margin: 8px 0 0;
  font-size: 14px;
}
.pad {
  padding: 8px 0;
}
.muted {
  color: var(--ch-sub);
}
</style>
