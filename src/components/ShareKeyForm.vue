<script setup lang="ts">
/**
 * What a share key can see: who it's for, Forecast and/or Activity, and all cameras or chosen properties and
 * cameras. Activity asks first and shows the state-law notice while it's on. Used to make a key and to edit one.
 */
import { computed } from 'vue';
import UiRow from './ui/UiRow.vue';
import UiSwitch from './ui/UiSwitch.vue';
import { confirmDialog } from '../composables/dialogs';
import { ACTIVITY_NOTICE, type ServerProperty } from '../lib/forecastServer';

export type ShareForm = { label: string; forecast: boolean; activity: boolean; all: boolean; properties: number[]; cameras: string[] };

const props = defineProps<{ modelValue: ShareForm; properties: ServerProperty[] | null; propertiesFailed?: boolean; notice?: string; idPrefix: string }>();
const emit = defineEmits<{ 'update:modelValue': [ShareForm] }>();

const f = computed(() => props.modelValue);
const set = (patch: Partial<ShareForm>) => emit('update:modelValue', { ...f.value, ...patch });
const notice = computed(() => props.notice || ACTIVITY_NOTICE);

async function setActivity(on: boolean) {
  if (!on) return set({ activity: false });
  const ok = await confirmDialog(
    'Share recent activity?',
    `${notice.value}\n\nThey'll see recent visits and sighting counts as text (never photos), for the cameras you pick.`,
    'Turn on',
  );
  if (ok) set({ activity: true });
}

const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
</script>

<template>
  <div class="form">
    <label class="field" :for="`${idPrefix}-label`">Who it's for</label>
    <input
      :id="`${idPrefix}-label`"
      class="ch-input"
      :value="f.label"
      maxlength="80"
      autocomplete="off"
      placeholder="e.g. Hunting buddy"
      @input="set({ label: ($event.target as HTMLInputElement).value })"
    />

    <div class="field">What they can see</div>
    <div class="card">
      <UiRow icon="weather-partly-cloudy" label="Forecast" sub="Hourly odds and best sit times">
        <template #right><UiSwitch :model-value="f.forecast" label="Forecast" @update:model-value="set({ forecast: $event })" /></template>
      </UiRow>
      <UiRow icon="history" label="Activity" sub="Recent visits and sightings, text only (no photos)">
        <template #right><UiSwitch :model-value="f.activity" label="Activity" @update:model-value="setActivity" /></template>
      </UiRow>
    </div>
    <p v-if="f.activity" class="law" role="note">{{ notice }}</p>

    <div class="field">Which cameras</div>
    <div class="card">
      <label class="pick">
        <input type="radio" :name="`${idPrefix}-all`" :checked="f.all" @change="set({ all: true })" />
        <span><b>All cameras</b><small>Including ones you add later</small></span>
      </label>
      <label class="pick" :class="{ off: !properties?.length }">
        <input type="radio" :name="`${idPrefix}-all`" :checked="!f.all" :disabled="!properties?.length" @change="set({ all: false })" />
        <span><b>Only the ones I pick</b><small>{{ properties?.length ? 'Choose properties or single cameras below' : propertiesFailed ? "Can't load your properties right now" : "This server doesn't list properties" }}</small></span>
      </label>
      <template v-if="!f.all && properties">
        <template v-for="p in properties" :key="p.property_id">
          <label class="pick sub1">
            <input
              type="checkbox"
              :checked="f.properties.includes(p.property_id)"
              @change="set({ properties: toggle(f.properties, p.property_id, checked($event)) })"
            />
            <span><b>{{ p.name }}</b><small>The whole property, including cameras added later</small></span>
          </label>
          <label v-for="c in p.cameras" :key="c.camera" class="pick sub2">
            <input
              type="checkbox"
              :checked="f.properties.includes(p.property_id) || f.cameras.includes(c.camera)"
              :disabled="f.properties.includes(p.property_id)"
              @change="set({ cameras: toggle(f.cameras, c.camera, checked($event)) })"
            />
            <span>{{ c.name || c.camera }}</span>
          </label>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.field {
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
  margin-top: 6px;
}
.card {
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
}
.law {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 13px;
  line-height: 18px;
}
.pick {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 15px;
}
.pick:last-child {
  border-bottom: 0;
}
.pick input {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  accent-color: var(--ch-brand);
}
.pick span {
  display: flex;
  flex-direction: column;
}
.pick b {
  font-weight: 500;
}
.pick small {
  font-size: 12px;
  color: var(--ch-sub);
}
.pick.off {
  opacity: 0.55;
}
.sub1 {
  padding-left: 28px;
}
.sub2 {
  padding-left: 60px;
}
</style>
