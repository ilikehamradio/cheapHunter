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
        downloaded maps and property lines) stays on your phone, or in your browser for the web app, and in backups you make, until you delete it or share it yourself.
      </p>
      <p class="t">To work, the app asks these public services for data, and they see the request and your internet address:</p>
      <ul>
        <li>USGS: map tiles and elevation for the area on screen.</li>
        <li>Esri ArcGIS Online: PAD-US public land (published by USGS) for the area on screen.</li>
        <li>
          State and county GIS servers (some hosted by Esri ArcGIS Online, state universities or state contractors): property lines and state public
          land for the area on screen.
        </li>
        <li>National Weather Service: the forecast for your location. The last forecast for the last few areas you looked at is kept on your phone, so it still shows when you have no signal.</li>
        <li>OpenStreetMap Nominatim: the words you type into place search.</li>
        <li>Google: only when you share or open a Google Maps short link (maps.app.goo.gl) with Cheap Hunter, the app asks Google where it points.</li>
        <li>GitHub: the web app’s files.</li>
        <li>
          Your own CheapHunter Forecast server, only if you pair one (off unless you do): the app asks it for its forecast, over https, or over plain http only if you agreed to that when pairing, with the key you
          scanned, and, if you use an admin access key, its status, when each camera ran, counts of when animals came (the charts), how good its forecast has been and how fresh its photos are, its animal-model re-check (how far it is, and your Pause, Resume or Undo), the visits and camera changes you log (and the ones you delete), the animal fixes you make (Wrong animal?, and photos you clear after Not an animal), your default camera for uploads and the share keys you make, change, remake, revoke, restore or delete (with the name and the optional “Who are they?” label you type for each: your own words, kept on your server, shown only to you). A new share key is shown once so you can send it yourself (QR code, Copy or your phone’s share sheet); the app doesn’t keep it or send it anywhere else. When you open Photos &amp; storage (admin access key only), the app asks it about its photo drive, its SFTP inbox (never its password) and SD-card copies, and follows copies in progress live while that screen is open (it stops when you leave it or the app goes to the background); that is text and numbers only and isn't saved on the phone either. With Upload photos (admin keys only), the photos you pick, or share to Cheap Hunter from another app, are sent to that server, and only to it, as they are (with their date and other details in the file, which the server needs for the photo's time); nothing is sent until you press Upload, and nothing about them is kept on the phone. With Server settings (admin keys only), the app asks the server for a one-time sign-in code and shows the server's own web page in a screen of its own, as a browser would: that page comes from your server, can show your own photos from it, and keeps a sign-in cookie that is cleared, and ended on the server, when you leave the screen or unpair (anything else that page saved on the phone, such as its last camera or theme, is cleared then too); the key itself is never given to the page. If that page's Use my location button asks for this phone's position, the app asks you first and uses Android's location permission; the position goes only to your own server's page, and the answer isn't kept after the screen closes. When you open the Season log (admin keys, and share keys the server’s owner allowed activity), the app asks it for each day’s visits and, in the Android app only, for the admin access key or a share key the owner allowed photos, those visits’ photos, with the key in a header, never in a web address (the web app asks for no photos); they are shown while the screen is open, kept in memory only and never saved on the phone. When you open the Gallery (admin access key, or a Privileged share key the owner gave it), the app asks it for the list of its photos and the pictures on screen, in the same way (in the Android app only, not in the web app). Only the photos you tap Save for go into your phone’s own photos, as the original files with everything the camera wrote in them (with a Privileged key, as copies without the GPS position and other hidden details); other apps you let see your photos can then see them, and a photo app that backs up to the cloud may upload them. Only the photos you tap Share for go to the app you pick in your phone’s share sheet, as copies without the GPS position and other hidden details; the app removes those copies after about an hour. A Trail Camera spot you link to one of that server's cameras (optional) shows, while the spot is open, that camera's forecast, its last 14 days of visits as counts (keys allowed activity) and, in the Android app only, its recent photos (keys allowed photos), fetched and kept the same way; none of that is saved with the spot. With an admin access key, the server's camera list also gives each camera's location, facing and field of view, kept on the phone with that list to suggest links; a share key's list never keeps them (a Privileged share key the owner gave Camera places shows them on the Server screen, asked for each time and not saved). Only if you tap Save to the server on a linked spot and confirm does the app send that spot's location, facing and field of view to the server. With an admin access key, a linked spot also asks the server which cameras watch the same spot and how far this one sees (kept in memory only while the spot is open), and sends only the choice you pick under Same spot as or Sees up to; Cameras and accuracy offers the same Same spot as choice. Otherwise the app never asks it for photos. That server is yours; Cheap
          Hunter’s authors don’t run it and see nothing from it. With an admin access key, the Server screen (in the forecast’s menu) also shows the server’s own “Check for new versions” switch (off unless you turn it on, here or in its settings): turning it on or off sends only that choice to your server. If it’s on, your server, not the app, contacts GitHub once a day for the newest version number, sending nothing about you, and the app only shows the notice your server gives it (hiding it with its ✕ saves only that version number on your phone). The server gets its weather from Open-Meteo itself; the app sends Open-Meteo nothing (its credit link only opens open-meteo.com in your browser when you tap it). The key, and the last forecast for each property and camera you looked at (kept so it still shows when you’re out of signal or the server is down) with its list of properties and cameras, stay on your phone and aren’t included in backups (a spot's link, the camera's id and the server's address, is part of the spot and is in backups). The saved forecast is text and numbers only (no photos, no key) and is deleted when you unpair, pair again, or the server stops accepting the key. A new server’s setup link, if you scan it here, opens in your browser (https links only); the app itself doesn’t contact it or send it a key.
        </li>
      </ul>
      <p class="t">
        Text boxes (Android): Android System WebView, the part of Android that draws the app’s screens, would on its own contact Google’s autofill
        server (content-autofill.googleapis.com) when you use a text box, such as place search. Turning autofill off in Android’s settings doesn’t stop
        it. Cheap Hunter blocks that request on the phone, so it isn’t sent. Only if your Android System WebView is too old for that (update it from
        the Play Store) does it still go to Google, with your internet address. It is encrypted, so we can’t see inside it; Android System WebView’s
        published source code says it holds coded summaries of the page’s text boxes, not what you type. In the web app, your browser’s own autofill
        settings apply.
      </p>
      <p class="t">Android doesn’t back up Cheap Hunter’s data to the cloud or copy it to a new phone; use “Back up my data” on the More page instead.</p>
      <p class="t">
        “Support the project” on the More page only opens the optional tip page (ko-fi.com) in your browser. The app loads nothing from Ko-fi, sends it
        nothing and has no in-app payment; what you do on that page is between you and Ko-fi.
      </p>
      <p class="t">
        Automatic backup (Android, off unless you turn it on) writes your backup to the one file you choose. If you choose a storage app (Proton
        Drive, Google Drive, Dropbox, Tresorit…), that app uploads it under its own terms; Cheap Hunter itself sends it nowhere. Add a password to
        encrypt the file first. Only a key made from the password is kept on your phone, never the password itself.
      </p>
      <p class="t">
        Sharing a spot sends only what you check, through your phone’s share sheet: never its link to a forecast-server camera or anything from that server. Photos are re-saved first, so their hidden data (GPS position,
        camera, times) isn’t sent.
      </p>
    </UiSection>

    <UiSection title="Landowners">
      <p class="t">
        Cheap Hunter never keeps or shows who owns private land from land records. The “official record” button opens the official county or state record
        site (some are run by the office’s vendor) in your browser; what you do there is between you and that site.
      </p>
      <p class="t">
        What you add yourself in the permission tracker (a landowner’s name, phone number, email, notes or signed permission documents) is saved on your phone
        and in every backup you make, including automatic backups. A backup is readable by anyone who has the file unless you add a password. The app never
        sends it anywhere else, unless you share it yourself. Treat it like your phone’s contacts. In New Jersey, some people’s names and contact details are
        protected by law (Daniel’s Law): only save details the landowner gave you for this purpose.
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
  line-height: 1.43;
}
ul {
  margin: 6px 0 0;
  padding: 0 14px 0 34px;
  font-size: 14px;
  line-height: 1.43;
}
ul + .t,
.t:last-of-type {
  padding-bottom: 12px;
}
</style>
