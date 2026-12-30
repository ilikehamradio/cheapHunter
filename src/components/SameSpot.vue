<script setup lang="ts">
/**
 * "Same spot as" in a camera's form: two or more cameras that watch the same spot count as one. Worked out from the
 * map, on its own, or these cameras (any number, checked). The choice is the form's: it saves with the form's Save.
 */
import type { ViewChoice } from '../lib/sameSpot';

const props = defineProps<{ view: ViewChoice; mates: string[]; others: { id: string; name: string; sub: string }[]; name: string }>();
const emit = defineEmits<{ 'update:view': [v: ViewChoice]; 'update:mates': [m: string[]] }>();
const CHOICES: { value: ViewChoice; label: string }[] = [
  { value: 'auto', label: 'Work it out from the map' },
  { value: 'own', label: 'No other camera (count it on its own)' },
  { value: 'same', label: 'These cameras:' },
];
const toggle = (id: string) => emit('update:mates', props.mates.includes(id) ? props.mates.filter((m) => m !== id) : [...props.mates, id]);
</script>

<template>
  <fieldset class="spot" data-test="cam-same">
    <legend>Same spot as</legend>
    <label v-for="c in CHOICES" :key="c.value" class="ck">
      <input type="radio" :name="`view-${name}`" :value="c.value" :checked="view === c.value" :data-test="`cam-same-${c.value}`" @change="emit('update:view', c.value)" />
      <span>{{ c.label }}</span>
    </label>
    <div v-if="view === 'same'" class="mates" role="group" aria-label="These cameras">
      <label v-for="o in others" :key="o.id" class="ck">
        <input type="checkbox" :checked="mates.includes(o.id)" :data-test="`cam-same-with-${o.id}`" @change="toggle(o.id)" />
        <span>{{ o.name }}<small v-if="o.sub">{{ o.sub }}</small></span>
      </label>
    </div>
    <p class="hint">Cameras that watch the same spot count an animal once, not once per camera.</p>
  </fieldset>
</template>

<style scoped>
.spot {
  margin: 12px 0 0;
  padding: 0;
  border: 0;
}
legend {
  padding: 0;
  font-weight: 600;
  font-size: 13px;
}
.ck {
  min-height: 32px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 0;
  font-size: 14px;
}
.ck input {
  flex: none;
  margin-top: 3px;
}
.ck small {
  display: block;
  color: var(--ch-sub);
}
.mates {
  margin-left: 24px;
}
.hint {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
