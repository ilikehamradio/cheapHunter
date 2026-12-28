<script setup lang="ts">
// "Wrong animal?": a card in the page (under the Season log card, under the photo in the viewer, or under a recent
// visit), never a pop-up over it: big buttons for what it really is, an optional "How many at once?", and ✕ Close.
// Picking one is the whole task: the picker closes and says what was picked (pick), and the screen shows it on the
// card at once while the fix is saved in the background (lib/fixAnimal.ts queueFix). No Undo step: tap "Wrong
// animal?" again to change it, as often as you like. The same words and order as the server's web page
// (webapp/fixanimal.js): the server sends the picker. Admin only (canFixAnimals); a server older than the feature
// gets a note that it needs an update instead of the buttons. It first asks the server what a fix would change (look):
// this photo only or the whole visit, and which other animals in it stay as they are. A server that can't say (older):
// the card's own words, and the full list of animals.
import { computed, onMounted, ref, watch } from 'vue';
import MdiIcon from './ui/MdiIcon.vue';
import { explainError } from '../lib/forecastServer';
import { FixGone, FixNeedsUpdate, getFixChoices, lookFix, othersText, scopeText, type FixChoice, type FixLook, type FixPick, type FixTarget } from '../lib/fixAnimal';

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
    /** The kinds in a card of several ("Buck + Doe": ["buck", "doe"]): asks which one is wrong, or the whole visit. */
    kinds?: string[] | null;
    /** The photo on a visit's card: "Only this photo" fixes just that one. */
    photo?: number | null;
    /** Opens on "Only this photo" (with `photo`): the Gallery's open photo, where the visit isn't what's looked at. */
    onlyFirst?: boolean;
  }>(),
  { from: null, was: '', most: 1, what: 'This photo', dark: false, kinds: null, photo: null, onlyFirst: false },
);
const emit = defineEmits<{ close: []; pick: [p: FixPick] }>();

const choices = ref<FixChoice[] | null>(null);
const old = ref(false);
const err = ref<string | null>(null);
const count = ref(Math.max(1, props.most || 1));
/** Which kind of a several-kinds card is wrong (null: the whole visit). Picking Buck fixes only the buck in it. */
const kind = ref<string | null>(null);
const several = computed(() => (props.kinds && props.kinds.length > 1 ? props.kinds : null));
const nameOf = (k: string) => choices.value?.find((c) => c.label === k)?.name ?? k.charAt(0).toUpperCase() + k.slice(1);
const only = ref(props.onlyFirst && props.photo != null);
/** What a fix would change (null: the server can't say). */
const look = ref<FixLook | null>(null);
const looking = ref(true);
const nowFrom = computed(() => (look.value ? look.value.now : (kind.value ?? props.from)));
const nowMost = computed(() => look.value?.most ?? (kind.value ? 1 : Math.max(1, props.most || 1)));
const more = ref(false);
/** Not an animal: a row of its own, on top. */
const none = computed(() => choices.value?.filter((c) => c.group === 'none') ?? []);
/** The usual animals and what it shows now; the rest behind "More animals" (an older server marks none: all of them). */
const usual = computed(() => {
  const shows = [kind.value ?? props.from, ...(look.value ? [look.value.now, ...look.value.labels.map((l) => l.label)] : [])];
  const rest = choices.value?.filter((c) => c.group !== 'none') ?? [];
  return { shown: rest.filter((c) => !c.more || shows.includes(c.label)), away: rest.filter((c) => c.more && !shows.includes(c.label)) };
});
/** Already that, and as many: picking it would change nothing. With another number it can be picked. */
const isNow = (c: FixChoice) => c.label === nowFrom.value;
const off = (c: FixChoice) => looking.value || (isNow(c) && (c.group === 'none' || c.group === 'people' || count.value === nowMost.value));
const nowTarget = computed<FixTarget>(() => {
  if (only.value && props.photo != null) {
    const from = kind.value ?? ('card' in props.target ? props.target.card.group : undefined);
    return { photo_id: props.photo, ...(from ? { from } : {}) };
  }
  if (!kind.value) return props.target;
  const t = props.target;
  return 'card' in t ? { card: { ...t.card, group: kind.value } } : { ...t, from: kind.value };
});
const nowWhat = computed(() => (kind.value ? `The ${nameOf(kind.value).toLowerCase()} in this visit` : props.what));
/** The picker shows once the choices and the first look are in. */
const ready = ref(false);
let asked = 0;
/** What it covers now, asked again when that changes. */
async function ask() {
  const mine = ++asked;
  looking.value = true;
  err.value = null;
  let l: FixLook | null = null;
  try {
    l = await lookFix(nowTarget.value);
  } catch (e) {
    if (mine === asked) err.value = e instanceof FixGone ? e.message : explainError(e);
  }
  if (mine !== asked) return;
  look.value = l;
  count.value = nowMost.value;
  looking.value = false;
}
watch([kind, only], ask);

onMounted(async () => {
  const first = ask();
  try {
    choices.value = await getFixChoices();
    await first;
    ready.value = true;
  } catch (e) {
    if (e instanceof FixNeedsUpdate) old.value = true;
    else err.value = explainError(e);
  }
});

/** Picked: the picker's job is done (the page shows it on the card and saves it). */
function pick(c: FixChoice) {
  const n = count.value !== nowMost.value && c.group !== 'none' && c.group !== 'people' ? count.value : undefined;
  emit('pick', { target: nowTarget.value, label: c.label, group: c.group, name: c.name, ...(n !== undefined ? { count: n } : {}), ...(look.value ? { looked: true as const } : {}) });
}
const counts = () => Array.from({ length: Math.max(6, nowMost.value) }, (_, i) => i + 1);
</script>

<template>
  <section class="fix" :class="{ dark }" role="region" aria-label="Fix a wrong animal" data-test="fix-sheet" @click.stop>
    <div class="head">
      <h3>What is it really?</h3>
      <button type="button" class="x" data-test="fix-close" aria-label="Close, keep it as it is" @click="emit('close')">
        <MdiIcon name="close" :size="18" /> Close
      </button>
    </div>
    <p v-if="old" class="msg" data-test="fix-old">
      Fixing a wrong animal needs a newer CheapHunter Forecast server. Update the server (its Settings → Updates), then try again.
    </p>
    <template v-else>
      <p v-if="was" class="was">It says: {{ was }}</p>
      <div v-if="several" class="which" role="group" aria-label="Which one is wrong?" data-test="fix-which">
        <span class="muted">Which one is wrong?</span>
        <button v-for="k in several" :key="k" type="button" class="chip" :aria-pressed="kind === k" :data-kind="k" @click="kind = k">
          {{ nameOf(k) }}
        </button>
        <button type="button" class="chip" :aria-pressed="!kind" data-kind="" @click="kind = null">All of them</button>
      </div>
      <div v-if="photo != null && (only || (look && look.photos > 1))" class="which" role="group" aria-label="What to change" data-test="fix-scope-pick">
        <span class="muted">What to change</span>
        <button type="button" class="chip" :aria-pressed="!only" data-only="" @click="only = false">The whole visit</button>
        <button type="button" class="chip" :aria-pressed="only" data-only="1" @click="only = true">Only this photo</button>
      </div>
      <div v-if="!ready && !err" class="muted pad"><span class="spinner" aria-hidden="true" /> Loading…</div>
      <template v-if="ready">
        <p v-if="looking" class="scope muted" role="status"><span class="spinner" aria-hidden="true" /> Checking what this changes…</p>
        <p v-else-if="look" class="scope" role="status" data-test="fix-scope">
          {{ scopeText(look) }} <span v-if="look.others.length" class="muted">{{ othersText(look) }}</span>
        </p>
        <div v-if="!err" data-test="fix-choices">
          <button v-for="c in none" :key="c.label" type="button" class="pick none" :data-label="c.label" :disabled="off(c)" @click="pick(c)">
            {{ c.name }}<small v-if="isNow(c)"> (now)</small>
            <small v-if="c.hint" class="hint">{{ c.hint }}</small>
          </button>
          <div class="grid" role="group" aria-label="What it really is">
            <button
              v-for="c in usual.shown"
              :key="c.label"
              type="button"
              class="pick"
              :class="{ deer: c.group === 'deer' }"
              :data-label="c.label"
              :disabled="off(c)"
              @click="pick(c)"
            >
              {{ c.name }}<small v-if="isNow(c)"> (now)</small>
            </button>
            <button v-if="usual.away.length" type="button" class="pick more" :aria-expanded="more" data-test="fix-more" @click="more = !more">
              {{ more ? 'Show fewer' : 'More animals' }}
            </button>
            <template v-if="more">
              <button v-for="c in usual.away" :key="c.label" type="button" class="pick" :data-label="c.label" :disabled="off(c)" @click="pick(c)">
                {{ c.name }}
              </button>
            </template>
          </div>
        </div>
        <label v-if="!err" class="count">
          How many at once?
          <select v-model.number="count" data-test="fix-count" :disabled="looking">
            <option v-for="n in counts()" :key="n" :value="n">{{ n }}</option>
          </select>
          <span v-if="nowMost > 1" class="muted">It counted {{ nowMost }}. If that’s wrong, change it, then tap the animal.</span>
        </label>
        <p v-if="!err" class="muted note">
          <template v-if="look">It counts right away</template><template v-else>{{ nowWhat }} will count as what you pick right away</template>, and the server learns
          from it for the photos that come in later. Picked the wrong one? Fix it again.
        </p>
      </template>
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
.pick.none {
  display: block;
  width: 100%;
  margin: 10px 0 0;
  padding: 10px 14px;
  text-align: left;
  border: 2px solid var(--ch-line);
}
.pick .hint {
  display: block;
  font-size: 13px;
  color: var(--ch-sub);
}
.pick.more {
  color: var(--ch-brand-ink);
}
.scope {
  margin: 8px 0 0;
  font-size: 15px;
}
.spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  vertical-align: -1px;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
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
  border: 1px solid var(--ch-field);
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
