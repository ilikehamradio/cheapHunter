<script setup lang="ts">
/**
 * How it works: how the forecast numbers are made, in plain words, for the owner and for a guest
 * with a share key. Words only (nothing here changes anything); the notes that these are estimates, where the
 * weather comes from, and "check your state's regulations" stay.
 */
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { forecastServer } from '../../lib/forecastServer';
import { getJson } from '../../lib/platform/http';
import { authHeaders } from '../../lib/chf/transport';
import { origin } from '../host';
import { visitGap } from '../method';

const admin = computed(() => forecastServer.pairing?.role === 'admin');
const gap = ref<number | null>(null);
onIonViewWillEnter(async () => {
  if (!admin.value) return; // the owner's setting; a guest reads it without the number
  try {
    gap.value = visitGap(await getJson(`${origin()}/web/api/config`, { headers: authHeaders(forecastServer.pairing?.token ?? ''), timeoutMs: 15000 }));
  } catch {
    gap.value = null; // said without the number
  }
});
</script>

<template>
  <AppPage title="How it works">
    <UiCols>
      <UiSection title="This week">
        <div class="block">
          <p>“When deer are moving” is a plain count of your own photos: on how many of the last days an animal came in the morning, and in the evening. It isn’t the chance for tomorrow.</p>
          <p>“Best first” puts the coming days in a rough order, from a model fitted on every hour your cameras ran. It weighs the time of day, light, air temperature, where the moon is (overhead, underfoot, rising or setting), how long since people were at the spot (people a camera saw, plus the trips you log), and the property when there is more than one. Recent weeks count more.</p>
          <p>Each day’s “Best time” is the best 2 hours of shooting light by the same model. The moon always counts; how much, up or down, comes from your own photos. The moon’s phase (new, full) counts only for the animals where the daily check finds it helps.</p>
          <p>Once a day the server checks the model against your own photos. It’s a rough guess, so don’t skip a day you can hunt because of it.</p>
        </div>
      </UiSection>
      <UiSection title="Your photos">
        <div class="block">
          <p>Each photo’s time comes from the photo itself or its file name, corrected for each camera’s clock setting<template v-if="admin"> (Settings, Cameras &amp; properties)</template>.</p>
          <p>Animals are found with MegaDetector, and each one is labeled by the species model. “Checked” photos were confirmed by eye.</p>
          <p data-test="method-gap">A visit is a run of photos of the same animal no more than {{ gap ?? 'a few' }} minutes apart. “Most in one photo” is the most of that animal in one picture: a minimum head count.</p>
          <p>The Season log and Patterns show only what the cameras recorded. With a few months of photos, small differences are chance.</p>
        </div>
      </UiSection>
      <template #more>
        <UiSection title="Light, weather and the rut">
          <div class="block">
            <p>Dawn and dusk are the hour around sunrise and sunset at your location. Without a location, the server only knows day from night<template v-if="admin"> (set it in Settings, Location &amp; time)</template>. The moon phase is worked out from the date, and the moon’s times from your location.</p>
            <p>Weather is hourly forecast data from <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0), fetched by this server for a point rounded to about 10 km.</p>
            <p>Each property’s rut date is a typical date for its state or province, from a table built into this server (dates published by state wildlife agencies). Nothing is looked up online. It’s an estimate.</p>
          </div>
        </UiSection>
        <UiSection title="Your responsibility">
          <div class="block" data-test="method-legal">
            <p>Forecast only: this server never sends live alerts. Forecasts and shooting times are estimates, not legal advice.</p>
            <p><b>Check your state’s regulations</b> on seasons, shooting hours, trail cameras, baiting and sharing game sightings.</p>
            <p v-if="admin">Sharing activity with other people is your choice.</p>
            <p v-else>This is a read-only view someone shared with you.</p>
          </div>
        </UiSection>
      </template>
    </UiCols>
  </AppPage>
</template>

<style scoped>
.block {
  padding: 12px 14px;
  font-size: 14px;
}
.block p {
  margin: 0;
}
.block p + p {
  margin-top: 10px;
}
.block a {
  color: var(--ch-brand-ink);
}
</style>
