<script setup lang="ts">
import { onMounted, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiSection from '../components/ui/UiSection.vue';
import WeatherCredit from '../components/WeatherCredit.vue';
import { BUILTIN_SOURCES } from '../lib/sources';

/**
 * Copyright and license notices for everything shipped in the app (required by the MIT, BSD and
 * Apache licenses of the libraries it bundles), plus credits for the data it shows.
 * third-party-licenses.txt is generated at build time (vite.config.ts); licenses-extra.txt is kept by hand.
 */
const bundled = ref('');
const extra = ref('');
const base = import.meta.env.BASE_URL ?? '/';

async function load(file: string) {
  try {
    const res = await fetch(`${base}${file}`);
    return res.ok ? await res.text() : '';
  } catch {
    return '';
  }
}

onMounted(async () => {
  [bundled.value, extra.value] = await Promise.all([load('third-party-licenses.txt'), load('licenses-extra.txt')]);
});

const credits = [
  'Basemaps: USGS The National Map (public domain); orthoimagery from USDA NAIP.',
  'Place search: Nominatim. Data © OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright).',
  'Weather: National Weather Service (public domain). Elevation: USGS 3D Elevation Program (public domain).',
  ...BUILTIN_SOURCES.map((s) => `${s.coverage} land data: ${s.attribution}.`),
];
</script>

<template>
  <AppPage title="Open-source licenses">
    <p class="muted pad" style="margin: 0">
      Cheap Hunter is free software under the GNU General Public License v3 or later; its source code is at github.com/ilikehamradio/CheapHunter. It is built
      on the open-source libraries below, which are used under their own licenses.
    </p>
    <UiSection title="Data credits">
      <p v-for="c in credits" :key="c" class="credit">{{ c }}</p>
      <p class="credit">Trail-cam forecast weather (fetched by your own CheapHunter Forecast server, not by the app): <WeatherCredit source="open-meteo" />, used under the Creative Commons Attribution 4.0 license.</p>
    </UiSection>
    <UiSection title="JavaScript libraries (all versions)">
      <pre v-if="bundled">{{ bundled }}</pre>
      <p v-else class="muted pad" style="margin: 0">This list is created when the app is built; it isn’t available in a development build.</p>
    </UiSection>
    <UiSection v-if="extra" title="Native libraries, fonts and other files">
      <pre>{{ extra }}</pre>
    </UiSection>
  </AppPage>
</template>

<style scoped>
pre {
  margin: 0;
  padding: 12px 14px;
  font-size: 11px;
  line-height: 15px;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}
.credit {
  margin: 0;
  padding: 8px 14px;
  font-size: 13px;
  border-bottom: 1px solid var(--ch-line);
}
</style>
