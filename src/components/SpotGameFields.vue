<script setup lang="ts">
/**
 * Game / subtype picker for Harvest and Sighting spots, and the optional harvest details
 * (date and time taken, weapon, antler points for bucks and bulls, weight). Renders nothing for
 * other spot types.
 * Emits only the changed fields; what a type doesn't use is cleared when the spot is saved
 * (markups.ts, cleanGame), so switching the type back and forth before saving loses nothing.
 *
 * The time taken uses the phone's own date-time picker (works offline, local time). A harvest
 * saved before the field existed shows "Not set"; `created` (passed for saved spots) offers a
 * one-tap "use the date marked" instead of filling it in silently.
 */
import { computed } from 'vue';
import UiChip from './ui/UiChip.vue';
import UiSection from './ui/UiSection.vue';
import {
  fromLocalInput, GAME, gameKind, hasGame, hasHarvestDetails, isAntlered, OTHER_GAME, OTHER_WEAPON, takenDate, toLocalInput, WEAPONS,
  type GameFields, type WeightUnit,
} from '../lib/game';
import { settings } from '../lib/settings';

const props = defineProps<{ icon: string; value: GameFields; created?: number }>();
const emit = defineEmits<{ update: [patch: Partial<GameFields>] }>();

const kind = computed(() => gameKind(props.value.game));
const antlered = computed(() => isAntlered(props.value.game, props.value.gameSubtype));
/** Unit for a weight: the one it was entered in, else the app's units setting. */
const unit = computed<WeightUnit>(() => props.value.weightUnit ?? (settings.units === 'metric' ? 'kg' : 'lb'));

function pickGame(id: string) {
  // tapping the selected game again clears it; a new game drops the old subtype
  emit('update', props.value.game === id ? { game: null, gameSubtype: null } : { game: id, gameSubtype: null });
}
function pickSubtype(id: string) {
  emit('update', { gameSubtype: props.value.gameSubtype === id ? null : id });
}
function pickWeapon(id: string) {
  emit('update', { weapon: props.value.weapon === id ? null : id });
}
const num = (e: Event) => {
  const t = (e.target as HTMLInputElement).value.trim().replace(',', '.');
  const v = Number(t);
  return t !== '' && Number.isFinite(v) ? v : null;
};
function onPoints(e: Event) {
  const v = num(e);
  emit('update', { antlerPoints: v === null ? null : Math.max(0, Math.round(v)) });
}
function onWeight(e: Event) {
  const v = num(e);
  emit('update', { weight: v, weightUnit: v === null ? props.value.weightUnit : unit.value });
}
</script>

<template>
  <UiSection v-if="hasGame(icon)" title="Game">
    <div class="block" data-test="game">
      <div class="chips">
        <UiChip v-for="g in GAME" :key="g.id" :label="g.label" :active="value.game === g.id" @click="pickGame(g.id)" />
      </div>
      <input
        v-if="value.game === OTHER_GAME"
        class="ch-input"
        maxlength="60"
        placeholder="What game?"
        aria-label="Other game"
        :value="value.gameOther ?? ''"
        @input="emit('update', { gameOther: ($event.target as HTMLInputElement).value })"
      />
      <template v-if="kind?.subtypes.length">
        <div class="muted">{{ kind.label }} (optional)</div>
        <div class="chips" data-test="subtypes">
          <UiChip v-for="s in kind.subtypes" :key="s.id" :label="s.label" :active="value.gameSubtype === s.id" @click="pickSubtype(s.id)" />
        </div>
      </template>
    </div>
  </UiSection>
  <UiSection v-if="hasHarvestDetails(icon)" title="Harvest details (optional)">
    <div class="block" data-test="harvest">
      <label class="field" data-test="taken">
        <span class="muted">Date and time taken</span>
        <input
          class="ch-input"
          type="datetime-local"
          aria-label="Date and time taken"
          :value="toLocalInput(value.takenAt)"
          @input="emit('update', { takenAt: fromLocalInput(($event.target as HTMLInputElement).value) })"
        />
      </label>
      <div v-if="value.takenAt == null" class="unset" data-test="taken-unset">
        <span class="muted">Not set</span>
        <UiChip label="Now" @click="emit('update', { takenAt: Date.now() })" />
        <UiChip v-if="created != null" :label="`Use date marked (${takenDate(created)})`" @click="emit('update', { takenAt: created })" />
      </div>
      <div class="muted">Weapon</div>
      <div class="chips">
        <UiChip v-for="x in WEAPONS" :key="x.id" :label="x.label" :active="value.weapon === x.id" @click="pickWeapon(x.id)" />
      </div>
      <input
        v-if="value.weapon === OTHER_WEAPON"
        class="ch-input"
        maxlength="60"
        placeholder="What weapon?"
        aria-label="Other weapon"
        :value="value.weaponOther ?? ''"
        @input="emit('update', { weaponOther: ($event.target as HTMLInputElement).value })"
      />
      <div class="row">
        <label v-if="antlered" class="field" data-test="points">
          <span class="muted">Antler points</span>
          <input class="ch-input" type="number" inputmode="numeric" min="0" max="60" step="1" aria-label="Antler points" :value="value.antlerPoints ?? ''" @input="onPoints" />
        </label>
        <label class="field">
          <span class="muted">Weight</span>
          <input class="ch-input" type="number" inputmode="decimal" min="0" step="any" aria-label="Weight" :value="value.weight ?? ''" @input="onWeight" />
        </label>
        <div class="field unit">
          <span class="muted">Unit</span>
          <div class="chips">
            <UiChip label="lb" :active="unit === 'lb'" @click="emit('update', { weightUnit: 'lb' })" />
            <UiChip label="kg" :active="unit === 'kg'" @click="emit('update', { weightUnit: 'kg' })" />
          </div>
        </div>
      </div>
      <div class="muted">Stays on this phone and in your backups. Sharing the spot leaves it out unless you check it. This is your own log, not a harvest report: check in or tag your harvest as your state requires.</div>
    </div>
  </UiSection>
</template>

<style scoped>
.block {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
}
.row {
  display: flex;
  gap: 10px;
  align-items: stretch; /* labels on one line */
}
.field {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.unit {
  flex: 0 0 auto;
}
.unit .chips {
  flex: 1; /* the lb / kg chips centered on the inputs beside them */
  align-items: center;
  flex-wrap: nowrap;
}
.unset {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
