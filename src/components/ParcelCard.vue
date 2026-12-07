<script setup lang="ts">
import { ref, watch } from 'vue';
import { useIonRouter } from '@ionic/vue';
import { getFeature, type FeatureRow } from '../lib/db';
import { copyText } from '../lib/platform/share';
import { ACCESS_LABELS, LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ featureKey: string }>();
defineEmits<{ close: [] }>();
const router = useIonRouter();
const f = ref<FeatureRow | null>(null);
const copied = ref(false);
watch(
  () => props.featureKey,
  async (k) => {
    copied.value = false;
    f.value = await getFeature(k);
  },
  { immediate: true },
);
const copy = async () => {
  await copyText(`${f.value?.owner ?? ''}\n${f.value?.mail}`);
  copied.value = true;
};
</script>

<template>
  <div v-if="f" class="map-card">
    <div class="swatch" :style="{ background: LAND_COLORS[f.cls ?? 'other'] ?? LAND_COLORS.other }" />
    <div style="flex: 1; min-width: 0">
      <div class="kicker">
        {{ f.kind === 'public' ? LAND_LABELS[f.cls ?? 'other'] : 'Private land' }}{{ f.acres ? ` · ${f.acres.toFixed(1)} ac` : '' }}
      </div>
      <div class="title">{{ f.kind === 'public' ? f.unit_name || f.owner : f.owner || 'Owner not listed' }}</div>
      <div v-if="f.kind === 'public'" class="sub">{{ f.owner }}{{ f.access ? ` · ${ACCESS_LABELS[f.access] ?? f.access}` : '' }}</div>
      <div v-else-if="f.mail" class="sub">Mail: {{ f.mail }}</div>
      <div v-else-if="f.site" class="sub">{{ f.site }}</div>
      <div class="card-actions">
        <button class="card-act" @click="router.push(`/parcel/${encodeURIComponent(f.key)}`)">
          <MdiIcon name="information-outline" :size="18" />Details
        </button>
        <button v-if="f.kind === 'parcel' && f.owner" class="card-act" @click="router.push(`/parcel/${encodeURIComponent(f.key)}?focus=contact`)">
          <MdiIcon name="account-search-outline" :size="18" />Find contact
        </button>
        <button v-if="f.kind === 'parcel' && f.mail" class="card-act" @click="copy">
          <MdiIcon :name="copied ? 'check' : 'content-copy'" :size="18" />{{ copied ? 'Copied' : 'Copy address' }}
        </button>
      </div>
    </div>
    <button class="icon-btn" aria-label="Close" @click="$emit('close')"><MdiIcon name="close" /></button>
  </div>
</template>

<style scoped>
.swatch {
  width: 6px;
  border-radius: 3px;
  flex-shrink: 0;
}
</style>
