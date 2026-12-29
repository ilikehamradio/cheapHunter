<script setup lang="ts">
/**
 * "I was at a camera" (A11), opened at the top of the Forecast page from its menu: which camera, what you did, when (Just now
 * picked, with This morning and Yesterday; the box is filled in and stays for other times) and a note, then Save or
 * Cancel. It sits in the page (no pop-up over it). The CheapHunter Forecast web app's Season log asks the same.
 */
import { computed, ref } from 'vue';
import UiButton from './ui/UiButton.vue';
import UiChip from './ui/UiChip.vue';
import type { CamPickCamera, CamPickProperty } from '../lib/cameraPick';
import type { VisitKind } from '../lib/forecastServer';
import { boxValue, fromBox, startWhere, visitKinds, visitProblem, whenPicks, whereAsChips, whereGroups } from '../lib/visitLog';

/**
 * takenDown: the server takes "Took the camera down" (hidden otherwise). startKind: opened from the server's hint
 * ("Took that camera down? Log it…"): that choice is picked already.
 */
const props = defineProps<{ properties: CamPickProperty[]; cameras: CamPickCamera[]; picked: string; saving?: boolean; takenDown?: boolean; startKind?: VisitKind }>();
const emit = defineEmits<{
  save: [visit: { ts: Date; note: string; propertyId?: number; camera?: string; kind: VisitKind; where: string }];
  cancel: [];
}>();

const groups = computed(() => whereGroups(props.properties, props.cameras));
const chips = computed(() => whereAsChips(groups.value));
const where = ref(startWhere(groups.value, props.picked));
// with no camera to pick (the server's list didn't load, or it has none) the choice would be a dead end: left out
const kinds = computed(() => visitKinds(!!props.takenDown && groups.value.some((g) => g.picks.some((x) => x.camera))));
const kind = ref<VisitKind>(props.startKind && kinds.value.some((k) => k.value === props.startKind) ? props.startKind : '');
/** Pick what was done from outside (the hint's Log it, tapped while the form is open): the rest stays as entered. */
function pickKind(k: VisitKind) {
  if (kinds.value.some((x) => x.value === k)) kind.value = k;
}
const picks = ref(whenPicks());
const when = ref<string | null>('now');
const box = ref(boxValue(picks.value[0].at));
const note = ref('');
const problem = ref<string | null>(null);
/** Something was filled in (the camera, what was done, another time, a note) that would be lost. */
const start = { where: where.value, kind: kind.value };
const dirty = () => where.value !== start.where || kind.value !== start.kind || when.value !== 'now' || !!note.value.trim();
defineExpose({ pickKind, dirty });

function pickWhen(v: string) {
  const p = picks.value.find((x) => x.value === v);
  if (!p) return;
  when.value = v;
  box.value = boxValue(p.at);
}
function typed(v: string) {
  box.value = v;
  when.value = null;
}
function save() {
  if (props.saving) return;
  const now = new Date();
  const at = when.value === 'now' ? now : fromBox(box.value);    // Just now: the time Save is tapped
  problem.value = visitProblem(where.value, at, now, kind.value);
  if (problem.value || !at) return;
  const pick = groups.value.flatMap((g) => g.picks).find((x) => x.value === where.value);
  emit('save', { ts: at, note: note.value.trim().slice(0, 200), propertyId: pick?.propertyId, camera: pick?.camera, kind: kind.value, where: where.value });
}
</script>

<template>
  <form class="visit" data-test="visit-form" @submit.prevent="save">
    <p class="muted why">Checked a card or filled a feeder? Tell the forecast: deer often stay away for a while after people visit.</p>

    <div class="q" role="group" aria-labelledby="visit-where">
      <div id="visit-where" class="lab">Which camera?</div>
      <div v-if="chips" class="chips" data-test="visit-where-chips">
        <UiChip v-for="p in groups[0].picks" :key="p.value" :label="p.label" :active="where === p.value" :aria-pressed="where === p.value" type="button" @click="where = p.value" />
      </div>
      <select v-else v-model="where" class="ch-input" aria-labelledby="visit-where" data-test="visit-where-select">
        <option value="" disabled>Pick a camera…</option>
        <template v-for="g in groups" :key="g.label ?? '-'">
          <optgroup v-if="g.label" :label="g.label">
            <option v-for="p in g.picks" :key="p.value" :value="p.value">{{ p.label }}</option>
          </optgroup>
          <template v-else>
            <option v-for="p in g.picks" :key="p.value" :value="p.value">{{ p.label }}</option>
          </template>
        </template>
      </select>
    </div>

    <div class="q" role="group" aria-labelledby="visit-what">
      <div id="visit-what" class="lab">What did you do? <span class="muted">(optional)</span></div>
      <div class="chips" data-test="visit-kind">
        <UiChip
          v-for="k in kinds"
          :key="k.value"
          :label="k.label"
          :active="kind === k.value"
          :aria-pressed="kind === k.value"
          type="button"
          @click="kind = kind === k.value ? '' : k.value"
        />
      </div>
    </div>

    <div class="q" role="group" aria-labelledby="visit-when">
      <div id="visit-when" class="lab">When?</div>
      <div class="chips" data-test="visit-when">
        <UiChip v-for="p in picks" :key="p.value" :label="p.label" :active="when === p.value" :aria-pressed="when === p.value" type="button" @click="pickWhen(p.value)" />
      </div>
      <input
        class="ch-input"
        type="datetime-local"
        aria-label="Date and time you were there"
        data-test="visit-time"
        :value="box"
        :max="boxValue(new Date(Date.now() + 3600e3))"
        @input="typed(($event.target as HTMLInputElement).value)"
      />
    </div>

    <label class="q">
      <span class="lab">Note <span class="muted">(optional)</span></span>
      <input v-model="note" class="ch-input" maxlength="200" placeholder="e.g. new batteries" data-test="visit-note" />
    </label>

    <p v-if="problem" class="problem" role="alert" data-test="visit-problem">{{ problem }}</p>
    <div class="actions">
      <UiButton title="Save" :loading="saving" type="button" data-test="visit-save" @click="save" />
      <UiButton title="Cancel" kind="secondary" type="button" data-test="visit-cancel" @click="emit('cancel')" />
    </div>
  </form>
</template>

<style scoped>
.visit {
  padding: 12px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.why {
  margin: 0;
}
.q {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.lab {
  font-weight: 600;
  font-size: 14px;
}
.lab .muted {
  font-weight: 400;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
select.ch-input {
  max-width: 100%;
  min-height: 44px;
}
.problem {
  margin: 0;
  color: var(--ch-danger);
  font-weight: 600;
}
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
</style>
