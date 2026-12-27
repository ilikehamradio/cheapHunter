<script setup lang="ts">
/** One box of Settings › Advanced: each setting is a switch or a drop-down; the page saves what's picked. */
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { choicesFor, type Advanced, type AdvancedField, type AdvancedKey } from '../admin';
import SettingRow from './SettingRow.vue';

defineProps<{ title: string; fields: AdvancedField[]; values: Advanced['values']; busy: Set<AdvancedKey> }>();
const emit = defineEmits<{ set: [f: AdvancedField, value: number | boolean] }>();
</script>

<template>
  <UiSection :title="title">
    <div class="grid">
      <template v-for="f in fields" :key="f.key">
        <SettingRow v-if="f.kind === 'switch'" :label="f.label" :sub="f.help" :busy="busy.has(f.key)" :tappable="values[f.key] !== null" :data-test="`adv-${f.key}`" @tap="emit('set', f, !values[f.key])">
          <UiSwitch v-if="values[f.key] !== null" :model-value="values[f.key] === true" :label="f.label" @update:model-value="(on) => emit('set', f, on)" />
          <span v-else class="unknown">Not known</span>
        </SettingRow>
        <SettingRow v-else :label="f.label" :sub="f.help" :busy="busy.has(f.key)" :data-test="`adv-${f.key}`">
          <select :aria-label="f.label" :value="values[f.key] ?? ''" :disabled="busy.has(f.key)" @change="emit('set', f, Number(($event.target as HTMLSelectElement).value))">
            <option v-if="values[f.key] === null" value="" disabled>Choose…</option>
            <option v-for="c in choicesFor(f, values[f.key] as number | null)" :key="c.value" :value="c.value">{{ c.label }}</option>
          </select>
        </SettingRow>
      </template>
    </div>
  </UiSection>
</template>

<style scoped>
.unknown {
  color: var(--ch-sub);
  font-size: 14px;
}
@media (min-width: 720px) {
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .grid > :nth-child(odd) {
    border-right: 1px solid var(--ch-line);
  }
  .grid > :last-child:nth-child(odd) {
    grid-column: 1 / -1;
    border-right: 0;
  }
}
/* the page itself is in two columns: one setting to a row in each */
@container page (min-width: 68.75em) {
  .grid {
    display: block;
  }
  .grid > :nth-child(odd) {
    border-right: 0;
  }
}
</style>
