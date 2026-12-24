<script setup lang="ts">
import AppPage from '../components/ui/AppPage.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { useNav } from '../composables/nav';
import { BASEMAPS } from '../lib/basemaps';
import { LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import { setSettings, settings, type SettingsData } from '../lib/settings';

type BoolKey = { [K in keyof SettingsData]: SettingsData[K] extends boolean ? K : never }[keyof SettingsData];
const { push } = useNav();
const land: [BoolKey, string, string?][] = [
  ['showParcels', 'Property lines', 'Tax parcel boundaries from county/state records'],
  ['showOwnerLabels', 'Acreage labels'],
  ['showPublicLand', 'Public land', 'Federal, state, local & conservation land (USGS PAD-US data)'],
  ['showContacts', 'Color parcels by permission status', 'From your landowner contact log'],
];
const yours: [BoolKey, string][] = [
  ['showWaypoints', 'Spots'],
  ['showTracks', 'Tracks'],
  ['showShapes', 'Saved areas & lines'],
];
/** The fill choices in words, not percentages (the stored value is unchanged). */
const SHADE_NAMES: Record<number, string> = { 0: 'Lines only', 0.1: 'Light', 0.2: 'Medium', 0.35: 'Dark' };
</script>

<template>
  <AppPage title="Map Layers">
    <UiSection title="Basemap">
      <div class="basemaps">
        <button v-for="b in BASEMAPS" :key="b.id" class="bm" :class="{ active: settings.basemap === b.id }" @click="setSettings({ basemap: b.id })">
          {{ b.name }}
        </button>
      </div>
    </UiSection>
    <UiSection title="Land ownership">
      <UiRow v-for="[k, label, sub] in land" :key="k" :label="label" :sub="sub">
        <template #right><UiSwitch :model-value="settings[k]" :label="label" @update:model-value="setSettings({ [k]: $event })" /></template>
      </UiRow>
      <div class="pad">
        <div class="muted">Fill inside property lines</div>
        <div class="chips" style="margin-top: 8px">
          <UiChip
            v-for="o in [0, 0.1, 0.2, 0.35]"
            :key="o"
            :label="SHADE_NAMES[o] ?? `${Math.round(o * 100)}%`"
            :active="settings.parcelOpacity === o"
            @click="setSettings({ parcelOpacity: o })"
          />
        </div>
      </div>
    </UiSection>
    <UiSection title="Your data">
      <UiRow v-for="[k, label] in yours" :key="k" :label="label">
        <template #right><UiSwitch :model-value="settings[k]" :label="label" @update:model-value="setSettings({ [k]: $event })" /></template>
      </UiRow>
    </UiSection>
    <UiSection title="Legend">
      <div v-for="(label, k) in LAND_LABELS" :key="k" class="legend">
        <span class="swatch" :style="{ background: LAND_COLORS[k] }" />{{ label }}
      </div>
      <p class="muted pad" style="margin: 0">
        Dashed outline = public land closed to public access. Always confirm access and hunting regulations with the managing agency.
      </p>
    </UiSection>
    <UiSection>
      <UiRow label="Manage data sources" icon="database-cog-outline" @click="push('/sources')" />
    </UiSection>
  </AppPage>
</template>

<style scoped>
.basemaps {
  display: flex;
  gap: 8px;
  padding: 12px;
}
.bm {
  flex: 1;
  padding: 18px 0;
  border-radius: 10px;
  background: var(--ch-soft-2);
  border: 0;
  font-weight: 700;
  color: var(--ch-ink);
  font-family: inherit;
}
.bm.active {
  background: var(--ch-brand);
  color: #fff;
}
.legend {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 14px;
  font-size: 15px;
}
.swatch {
  width: 22px;
  height: 16px;
  border-radius: 3px;
  border: 1px solid rgba(0, 0, 0, 0.2);
}
</style>
