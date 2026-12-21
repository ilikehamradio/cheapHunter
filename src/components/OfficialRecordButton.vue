<script setup lang="ts">
import { computed } from 'vue';
import type { FeatureRow } from '../lib/db';
import { officialLookup } from '../lib/govLinks';
import { openExternal } from '../lib/platform/share';
import type { DataSource } from '../lib/sources';
import MdiIcon from './ui/MdiIcon.vue';

/**
 * "Who owns this?" for a private parcel. Cheap Hunter downloads no owner information:
 * this opens the county's or state's own site in the phone's browser.
 */
const props = defineProps<{ f: FeatureRow; src: DataSource | null }>();
const lookup = computed(() => officialLookup(props.f, props.src));
function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
const site = computed(() => (lookup.value ? lookup.value.site ?? hostOf(lookup.value.url) : ''));
const note = computed(() =>
  lookup.value?.kind === 'map'
    ? 'Opens the state’s map at this parcel; tap the parcel there.'
    : lookup.value?.kind === 'directory'
      ? 'Opens the list of county offices.'
      : null,
);
</script>

<template>
  <div class="official">
    <template v-if="lookup">
      <button class="official-btn" @click="openExternal(lookup.url)">
        <MdiIcon name="bank-outline" :size="22" color="#fff" />
        <div class="lb">
          <div class="ll">Who owns this? Open the official record</div>
          <div class="ls">{{ lookup.label }} · {{ site }}</div>
        </div>
        <MdiIcon name="open-in-new" :size="18" color="#fff" />
      </button>
      <div v-if="note" class="muted note">{{ note }}</div>
    </template>
    <div v-else class="muted note">Ask the county assessor’s office; it keeps the official ownership records.</div>
  </div>
</template>

<style scoped>
.official {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.official-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  border: 0;
  border-radius: 10px;
  background: var(--ch-brand);
  color: #fff;
  text-align: left;
  font-family: inherit;
}
.official-btn:active {
  opacity: 0.85;
}
.lb {
  flex: 1;
  min-width: 0;
}
.ll {
  font-size: 15px;
  font-weight: 700;
}
.ls {
  font-size: 12px;
  opacity: 0.9;
  overflow-wrap: anywhere;
}
.note {
  font-size: 12px;
}
</style>
