<script setup lang="ts">
/**
 * Settings on the server shell: a row for every section (each opens its own screen here), and what needs a look. A guest sees which key they used and a way to sign out, nothing to change.
 */
import { onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, ref, shallowRef } from 'vue';
import CameraPlaces from '../../components/CameraPlaces.vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { forecastServer, getStatus, waitingForCameraNote, type ServerStatus } from '../../lib/forecastServer';
import { canSeePhotos } from '../../lib/serverPhotos';
import { canSeePlaces } from '../../lib/shareAccess';
import { updateInfo, visibleUpdateLine } from '../../lib/serverUpdates';
import { signOut } from '../host';
import { hashRoute, SERVER_SECTIONS } from '../nav';
import OwnerNotices from '../parts/OwnerNotices.vue';
import SettingRow from '../parts/SettingRow.vue';
import { LOOKS, setLook } from '../look';
import { openExternal } from '../../lib/platform/share';
import { settings } from '../../lib/settings';
import { TIP_FINE_PRINT, TIP_URL } from '../../lib/support';


const router = useIonRouter();
const p = computed(() => forecastServer.pairing);
const admin = computed(() => p.value?.role === 'admin');
const photos = computed(() => canSeePhotos(p.value));
const busy = ref(false);

// what needs a look, named, each with the one place to fix it (what This week says at its top, and the animal
// models: without them no photo is ever checked)
const status = shallowRef<ServerStatus | null>(null);
/** The server's own words when an update would delete photos kept on it; '' when none are (they're on SFTP, a cloud…). */
const atRisk = computed(() => {
  const m = (status.value?.photos_at_risk as { message?: unknown } | null | undefined)?.message;
  return typeof m === 'string' ? m.slice(0, 300) : '';
});
onIonViewWillEnter(async () => {
  if (!admin.value) return;
  try {
    status.value = await getStatus();
  } catch {
    // offline: nothing flagged, the rows below still open the server's pages
  }
});
const needs = computed(() => {
  const st = status.value;
  const out: { label: string; sub: string; hash: string; test: string }[] = [];
  if (atRisk.value) out.push({ label: 'Your photos could be lost', sub: atRisk.value, hash: '#settings/photos', test: 'need-keep' });
  if (!st) return out;
  if (st.detector_installed === false)
    out.push({ label: 'Download the animal models', sub: 'A one-time download. Until then new photos wait and nothing is counted.', hash: '#models', test: 'need-models' });
  if (st.location_set === false)
    out.push({ label: 'Set your location', sub: 'The weather and the forecast need to know where your cameras are.', hash: '#settings/location', test: 'need-location' });
  const waiting = waitingForCameraNote(st);
  if (waiting) out.push({ label: 'Pick a camera for some photos', sub: waiting, hash: '#settings/photos', test: 'need-camera' });
  const update = visibleUpdateLine(updateInfo(st), null);
  if (update) out.push({ label: 'A new version is out', sub: update, hash: '#settings/status', test: 'need-update' });
  return out;
});

const open = (hash: string) => {
  const to = hashRoute(hash);
  if (to) router.push(to);
  else router.push('/account');
};

async function out() {
  if (busy.value) return;
  busy.value = true;
  try {
    await signOut();
    router.navigate('/signin', 'root', 'replace');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppPage title="Settings">
    <UiCols>
      <template v-if="admin">
        <OwnerNotices />
        <UiSection v-if="needs.length" title="Needs a look">
          <UiRow v-for="n in needs" :key="n.test" :label="n.label" :sub="n.sub" icon="alert-outline" icon-color="var(--ch-accent)" :data-test="n.test" @click="open(n.hash)" />
        </UiSection>
        <UiSection title="Your forecast">
          <UiRow label="Cameras and accuracy" sub="When each camera ran, and how good the forecast is" icon="chart-box-outline" data-test="set-check" @click="router.push('/forecast/check')" />
          <UiRow label="Activity charts" sub="When the animals came: by hour, day and week" icon="chart-box-outline" data-test="set-activity" @click="router.push('/forecast/activity')" />
          <UiRow label="Share your forecast" sub="Read-only keys for a hunting buddy" icon="share-variant-outline" data-test="set-share" @click="router.push('/forecast/share')" />
          <UiRow label="Upload photos" sub="From this computer or phone" icon="upload" data-test="set-upload" @click="router.push('/forecast/upload')" />
        </UiSection>
        <UiSection title="Photos and help">
          <UiRow label="Teach" sub="Tell it which animal is in a photo, so it gets them right more often" icon="check" data-test="set-teach" @click="router.push('/teach')" />
          <UiRow label="Photos" sub="Bucks and the less common visitors" icon="image-outline" data-test="set-photos" @click="router.push('/photos')" />
          <UiRow label="How to" sub="Steps with a picture of each screen" icon="help-circle-outline" data-test="set-howto" @click="router.push('/howto')" />
          <UiRow label="How it works" sub="How the forecast numbers are made" icon="information-outline" data-test="set-method" @click="router.push('/how-it-works')" />
        </UiSection>
      </template>
      <UiSection v-else title="Signed in">
        <UiRow label="Shared by the owner" :sub="p?.label ? `Key: ${p.label}` : undefined" icon="key-outline" />
        <UiRow v-if="photos" label="Photos" sub="Bucks and the less common visitors" icon="image-outline" data-test="guest-photos" @click="router.push('/photos')" />
        <UiRow label="How to" sub="Steps with a picture of each screen" icon="help-circle-outline" data-test="guest-howto" @click="router.push('/howto')" />
        <UiRow label="How it works" sub="How the forecast numbers are made" icon="information-outline" data-test="guest-method" @click="router.push('/how-it-works')" />
        <p class="note in">This key can only look at what the owner shared. It can't change anything.</p>
      </UiSection>
      <CameraPlaces v-if="canSeePlaces(p)" />
      <UiSection title="This browser">
        <SettingRow label="Light or dark" sub="Automatic follows this device" data-test="set-look">
          <select class="ch-select" aria-label="Light or dark" :value="settings.appearance ?? 'system'" data-test="set-look-pick" @change="setLook(($event.target as HTMLSelectElement).value)">
            <option v-for="l in LOOKS" :key="l.value" :value="l.value">{{ l.label }}</option>
          </select>
        </SettingRow>
      </UiSection>
      <template #more>
        <template v-if="admin">
          <UiSection title="On this server">
            <UiRow
              v-for="s in SERVER_SECTIONS"
              :key="s.id"
              :label="s.label"
              :sub="s.sub"
              :icon="s.icon"
              :data-test="`set-${s.id}`"
              @click="s.to ? router.push(s.to) : open(`#settings/${s.id}`)"
            />
          </UiSection>
        </template>
        <UiSection title="Support the project">
          <UiRow label="Leave a tip" sub="Optional. Opens ko-fi.com in a new tab" icon="coffee-outline" data-test="set-tip" @click="openExternal(TIP_URL)" />
          <p class="note in">{{ TIP_FINE_PRINT }}</p>
        </UiSection>
        <div class="out">
          <UiButton title="Sign out" kind="secondary" icon="key-outline" :loading="busy" data-test="sign-out" @click="out" />
        </div>
      </template>
    </UiCols>
  </AppPage>
</template>

<style scoped>
.note {
  color: var(--ch-sub);
  margin: 8px 20px 0;
  font-size: 14px;
}
.note.in {
  margin: 8px 14px 12px;
}
.out {
  margin: 18px 16px 0;
}
</style>
