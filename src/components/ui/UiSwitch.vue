<script setup lang="ts">
import { nextTick } from 'vue';
const props = defineProps<{ modelValue: boolean; label?: string }>();
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();
/** Ask for the change, then show the real value: a parent that says no (or asks first) isn't overruled by the box. */
function onChange(e: Event) {
  const box = e.target as HTMLInputElement;
  emit('update:modelValue', box.checked);
  void nextTick(() => (box.checked = props.modelValue));
}
</script>

<template>
  <label class="switch" @click.stop>
    <input type="checkbox" :checked="modelValue" :aria-label="label" @change="onChange" />
    <span class="track"><span class="knob" /></span>
  </label>
</template>

<style scoped>
.switch {
  position: relative;
  display: inline-block;
  flex-shrink: 0;
  padding: 8px 0; /* a 44 px tall target around the 28 px switch */
}
input {
  position: absolute;
  opacity: 0;
  inset: 0;
  margin: 0;
}
.track {
  display: block;
  width: 46px;
  height: 28px;
  border-radius: 14px;
  background: var(--ch-switch-off);
  transition: background 0.15s;
  position: relative;
}
.knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
  transition: transform 0.15s;
}
input:checked + .track {
  background: var(--ch-brand);
}
input:checked + .track .knob {
  transform: translateX(18px);
}
</style>
