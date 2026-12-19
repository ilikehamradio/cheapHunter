<script setup lang="ts">
import AppPage from '../components/ui/AppPage.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { copyText, openExternal } from '../lib/platform/share';
import { PRIVACY_EMAIL } from '../lib/privacy';
import { toast } from '../composables/dialogs';

const subject = encodeURIComponent('Cheap Hunter privacy question');
async function copyEmail() {
  await copyText(PRIVACY_EMAIL);
  await toast('Email address copied');
}
</script>

<template>
  <AppPage title="Privacy">
    <UiSection title="Your data">
      <p class="t">
        Cheap Hunter has no accounts, no ads, no analytics and no server of its own. Everything you save (spots, tracks, contacts, notes, photos,
        downloaded maps and property lines) stays on your phone, or in your browser for the web app, until you delete it or share it yourself.
      </p>
      <p class="t">To work, the app asks these public services for data, and they see the request and your internet address:</p>
      <ul>
        <li>USGS: map tiles and elevation for the area on screen.</li>
        <li>Esri ArcGIS Online: PAD-US public land (published by USGS) for the area on screen.</li>
        <li>
          State and county GIS servers (some hosted by Esri ArcGIS Online, state universities or state contractors): property lines and state public
          land for the area on screen.
        </li>
        <li>National Weather Service: the forecast for your location.</li>
        <li>OpenStreetMap Nominatim: the words you type into place search.</li>
        <li>Google: only when you share or open a Google Maps short link (maps.app.goo.gl) with Cheap Hunter, the app asks Google where it points.</li>
        <li>GitHub: the web app’s files.</li>
      </ul>
      <p class="t">Android doesn’t back up Cheap Hunter’s data to the cloud or copy it to a new phone; use “Back up my data” in Settings instead.</p>
      <p class="t">
        Automatic backup (Android, off unless you turn it on) writes your backup to the one file you choose. If you choose a storage app (Proton
        Drive, Google Drive, Dropbox, Tresorit…), that app uploads it under its own terms; Cheap Hunter itself sends it nowhere. Add a password to
        encrypt the file first. Only a key made from the password is kept on your phone, never the password itself.
      </p>
      <p class="t">
        Sharing a spot sends only what you check, through your phone’s share sheet. Photos are re-saved first, so their hidden data (GPS position,
        camera, times) isn’t sent.
      </p>
    </UiSection>

    <UiSection title="Landowners">
      <p class="t">
        Cheap Hunter never keeps or shows who owns private land from land records. The “official record” button opens the official county or state record
        site (some are run by the office’s vendor) in your browser; what you do there is between you and that site.
      </p>
      <p class="t">
        What you add yourself in the permission tracker (a landowner’s name, phone number, notes or signed permission documents) stays on your phone
        and is never sent anywhere by the app, unless you share it or make a backup yourself (a backup can be protected with a password). Treat it like your phone’s contacts.
      </p>
    </UiSection>

    <UiSection title="Questions">
      <p class="t">Questions about privacy in Cheap Hunter:</p>
      <UiRow icon="email-outline" label="Email us" :sub="PRIVACY_EMAIL" @click="openExternal(`mailto:${PRIVACY_EMAIL}?subject=${subject}`)" />
      <UiRow icon="content-copy" label="Copy email address" @click="copyEmail" />
    </UiSection>
  </AppPage>
</template>

<style scoped>
.t {
  margin: 0;
  padding: 10px 14px 0;
  font-size: 14px;
  line-height: 20px;
}
ul {
  margin: 6px 0 0;
  padding: 0 14px 0 34px;
  font-size: 14px;
  line-height: 20px;
}
ul + .t,
.t:last-of-type {
  padding-bottom: 12px;
}
</style>
