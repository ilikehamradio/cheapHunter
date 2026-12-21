<script setup lang="ts">
import { CC_BY_4_URL, NWS_URL, OPEN_METEO_URL } from '../lib/weatherCredits';
import { openExternal } from '../lib/platform/share';

/** A small, linked credit line for the weather shown on a screen. Links open in the system browser. */
defineProps<{ source: 'open-meteo' | 'nws' }>();
</script>

<template>
  <span v-if="source === 'open-meteo'" class="weather-credit">
    <a :href="OPEN_METEO_URL" data-test="open-meteo-link" @click.prevent="openExternal(OPEN_METEO_URL)">Weather data by Open-Meteo.com</a>
    (<a :href="CC_BY_4_URL" data-test="cc-by-link" @click.prevent="openExternal(CC_BY_4_URL)">CC BY 4.0</a>)
  </span>
  <span v-else class="weather-credit">
    Forecast: National Weather Service (<a :href="NWS_URL" data-test="nws-link" @click.prevent="openExternal(NWS_URL)">weather.gov</a>)
  </span>
</template>

<style scoped>
.weather-credit a {
  color: inherit;
  text-decoration: underline;
}
</style>
