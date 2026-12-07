<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { confirmDialog, showAlert } from '../composables/dialogs';
import { deleteCustomSource, deleteSourceData, saveCustomSource, uid } from '../lib/db';
import { allSources, fetchLayerInfo } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { setSettings, settings } from '../lib/settings';
import { extentToBbox, guessFieldMap, type DataSource } from '../lib/sources';

const sources = ref<DataSource[]>([]);
const url = ref('');
const busy = ref(false);
const load = async () => (sources.value = await allSources());
onIonViewWillEnter(load);

const builtin = computed(() => sources.value.filter((x) => !x.custom));
const custom = computed(() => sources.value.filter((x) => x.custom));
const setEnabled = (id: string, v: boolean) => setSettings({ enabledSources: { ...settings.enabledSources, [id]: v } });

async function add() {
  const u = url.value.trim().replace(/\/query.*$/, '').replace(/\?.*$/, '').replace(/\/$/, '');
  if (!/\/(FeatureServer|MapServer)\/\d+$/.test(u)) {
    await showAlert(
      'Need a layer URL',
      'Paste an ArcGIS REST layer URL ending in /FeatureServer/0 or /MapServer/<number>. Most county GIS sites list one under "REST services" or "API".',
    );
    return;
  }
  busy.value = true;
  try {
    const info = await fetchLayerInfo(u);
    if (info.geometryType !== 'esriGeometryPolygon') throw new Error('That layer is not a polygon (parcel) layer.');
    const names: string[] = (info.fields ?? []).map((f: any) => f.name);
    const fields = guessFieldMap(names);
    if (!fields.owner.length) throw new Error(`Couldn't find an owner-name field. Fields: ${names.slice(0, 25).join(', ')}`);
    const [cx, cy] = mapBus.center;
    const src: DataSource = {
      id: `custom-${uid()}`,
      name: info.name ?? 'Custom parcels',
      kind: 'parcel',
      url: u,
      coverage: 'Custom',
      bbox: extentToBbox(info.extent) ?? [cx - 1, cy - 1, cx + 1, cy + 1],
      fields,
      attribution: info.copyrightText || `County GIS: ${new URL(u).host}`,
      custom: true,
    };
    await saveCustomSource(src);
    url.value = '';
    await load();
    await showAlert(
      'Source added',
      `${src.name}<br>Owner field: ${fields.owner[0]}<br>Mailing: ${fields.mail?.join(', ') || 'not found'}<br>Acres: ${fields.acres ?? 'calculated from shape'}`,
    );
  } catch (e: any) {
    await showAlert('Could not add source', e?.message ?? String(e));
  } finally {
    busy.value = false;
  }
}

async function remove(src: DataSource) {
  if (!(await confirmDialog(src.custom ? 'Remove source?' : 'Delete downloaded data?', src.name, src.custom ? 'Remove' : 'Delete data', true))) return;
  if (src.custom) await deleteCustomSource(src.id);
  else await deleteSourceData(src.id);
  mapBus.bumpData();
  await load();
}
</script>

<template>
  <AppPage title="Data Sources">
    <p class="muted" style="margin: 0; padding: 16px 16px 0">
      Land ownership comes straight from public government GIS services — no subscription. Statewide parcel data with owner names is built in for the states below;
      for anywhere else, add your county’s public parcel layer.
    </p>
    <UiSection title="Built-in sources">
      <UiRow
        v-for="src in builtin"
        :key="src.id"
        :label="`${src.coverage} · ${src.name}`"
        :sub="src.kind === 'public' ? 'Public land nationwide' : src.fields.mail ? 'Owner name + mailing address' : 'Owner name'"
        @click="remove(src)"
      >
        <template #right><UiSwitch :model-value="settings.enabledSources[src.id] !== false" :label="src.name" @update:model-value="setEnabled(src.id, $event)" /></template>
      </UiRow>
    </UiSection>
    <UiSection title="Your county sources">
      <UiRow v-for="src in custom" :key="src.id" :label="src.name" :sub="src.url" @click="remove(src)">
        <template #right><UiSwitch :model-value="settings.enabledSources[src.id] !== false" :label="src.name" @update:model-value="setEnabled(src.id, $event)" /></template>
      </UiRow>
      <div class="form">
        <input
          v-model="url"
          class="ch-input"
          type="url"
          autocapitalize="none"
          autocorrect="off"
          placeholder="https://…/arcgis/rest/services/Parcels/FeatureServer/0"
        />
        <UiButton title="Add county parcel layer" icon="plus" :loading="busy" :disabled="!url.trim()" @click="add" />
        <div class="muted">Tip: search “[your county] GIS parcels FeatureServer”. Many counties and states publish free public parcel layers with owner names.</div>
      </div>
    </UiSection>
    <p class="muted" style="margin: 16px; font-size: 11px">
      Tap a source to delete its downloaded data. Turning a source off hides it from new downloads and browsing.
    </p>
  </AppPage>
</template>

<style scoped>
.form {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
