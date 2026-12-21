<script setup lang="ts">
import { FORECAST_SETUP_GUIDE_URL } from '../lib/forecastServer';
import { openExternal } from '../lib/platform/share';

/** Points someone without a forecast server to the server's setup guide. Opens in the system browser. */
</script>

<template>
  <p class="setup-guide" data-test="forecast-setup-guide">
    To set up your own forecast server, see the
    <a :href="FORECAST_SETUP_GUIDE_URL" data-test="forecast-setup-guide-link" @click.prevent="openExternal(FORECAST_SETUP_GUIDE_URL)">CheapHunter Forecast setup guide</a>
    on GitHub.
  </p>
</template>

<style scoped>
.setup-guide a {
  color: inherit;
  text-decoration: underline;
}
</style>
