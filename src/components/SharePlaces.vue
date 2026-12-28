<script setup lang="ts">
/**
 * Which places a share key covers (ShareKeyForm): All my places, one property, or Pick cameras…. For a Privileged key
 * (`theirs`) with several properties it asks whose property it is, and says so when none was picked.
 */
import { computed } from 'vue';
import type { ServerProperty } from '../lib/forecastServer';
import type { ShareForm } from './ShareKeyForm.vue';

const props = defineProps<{ form: ShareForm; properties: ServerProperty[] | null; propertiesFailed?: boolean; idPrefix: string; theirs: boolean; missing?: boolean }>();
const emit = defineEmits<{ set: [Partial<ShareForm>] }>();
const f = computed(() => props.form);
const set = (patch: Partial<ShareForm>) => emit('set', patch);
const many = computed(() => (props.properties?.length ?? 0) > 1);
const canPick = computed(() => !!props.properties?.length);
const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
const pickSub = computed(() =>
  props.properties?.length ? '' : props.propertiesFailed ? "Can't load your properties right now" : "This server doesn't list properties",
);
</script>

<template>
  <div class="where">
    <label class="field" :for="`${idPrefix}-places`">{{ theirs && many ? 'Which property is theirs?' : 'Which places?' }}</label>
    <select
      :id="`${idPrefix}-places`"
      class="ch-input places"
      :value="f.places"
      data-test="places"
      @change="set({ places: ($event.target as HTMLSelectElement).value })"
    >
      <option v-if="!f.places" value="" disabled>Pick their property…</option>
      <option value="all">All my places</option>
      <template v-if="many">
        <option v-for="p in properties ?? []" :key="p.property_id" :value="`p${p.property_id}`">{{ p.name }}</option>
      </template>
      <option v-if="canPick || f.places === 'pick'" value="pick">Pick cameras…</option>
    </select>
    <p v-if="missing && !f.places" class="err" role="alert" data-test="place-missing">Pick which property is theirs. They see only that one.</p>
    <p v-if="pickSub" class="sub">{{ pickSub }}</p>
    <template v-if="f.places === 'pick' && properties">
      <p v-if="many" class="sub">A whole property also covers cameras you add there later.</p>
      <div class="card picklist">
        <template v-for="p in properties" :key="p.property_id">
          <label v-if="many" class="pick">
            <input
              type="checkbox"
              :checked="f.properties.includes(p.property_id)"
              @change="set({ properties: toggle(f.properties, p.property_id, checked($event)) })"
            />
            <span><b>{{ p.name }}</b> (all of it)</span>
          </label>
          <label v-for="c in p.cameras" :key="c.camera" class="pick" :class="{ sub1: many }">
            <input
              type="checkbox"
              :checked="f.properties.includes(p.property_id) || f.cameras.includes(c.camera)"
              :disabled="f.properties.includes(p.property_id)"
              @change="set({ cameras: toggle(f.cameras, c.camera, checked($event)) })"
            />
            <span>{{ c.name || c.camera }}</span>
          </label>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.where {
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
.sub {
  margin: 0;
  font-size: 13px;
  line-height: 1.38;
  color: var(--ch-sub);
}
.err {
  margin: 0;
  font-size: 14px;
  color: var(--ch-danger);
}
.card {
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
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
  min-width: 0;
  overflow-wrap: anywhere;
}
.pick b {
  font-weight: 600;
}
.sub1 {
  padding-left: 46px;
}
</style>
