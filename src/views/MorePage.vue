<script setup lang="ts">
import { pickFiles } from '../lib/platform/pickers';
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { choose, confirmDialog, passwordDialog, showAlert, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import {
  autoBackup, autoBackupSupported, chooseBackupFile, forgetBackupFile, runAutoBackup, setAutoBackupEnabled, setAutoBackupPassword,
} from '../lib/autoBackup';
import {
  decryptBackup, describeCounts, describeDifferences, describeRestored, isEncryptedBackup, readBackup, restoreBackup, restoreDifferences, skippedWarning,
  writeBackupFile,
} from '../lib/backup';
import { deleteAllTiles } from '../lib/basemaps';
import { storageStats } from '../lib/db';
import { formatCoord } from '../lib/geo';
import { clearBrowseCache } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { exportGpx } from '../lib/markups';
import { readPicked } from '../lib/platform/files';
import { openExternal, shareFile } from '../lib/platform/share';
import { downloads } from '../lib/regions';
import { setSettings, settings } from '../lib/settings';
import { GUIDE_SITE_URL } from '../lib/guideLinks';
import { TIP_FINE_PRINT, TIP_TEXT, TIP_URL } from '../lib/support';

const { push } = useNav();
const stats = ref({ n: 0, parcels: 0, pub: 0 });
onIonViewWillEnter(async () => (stats.value = await storageStats()));

async function gpx() {
  try {
    await exportGpx();
  } catch (e: any) {
    await showAlert('Export failed', String(e?.message ?? e));
  }
}
const busy = ref<'backup' | 'restore' | null>(null);
const canceled = (e: any) => /cancel/i.test(String(e?.message ?? e));

/** Optional password, typed twice. '' = none, null = canceled or mismatched. */
async function askPassword(okText: string, message = "Leave blank for no password. A forgotten password can't be recovered."): Promise<string | null> {
  const password = await passwordDialog('Password (optional)', { message, placeholder: 'No password', okText });
  if (password === null) return null;
  if (password) {
    const again = await passwordDialog('Confirm password', { placeholder: 'Type it again', okText });
    if (again === null) return null;
    if (again !== password) {
      await showAlert("Passwords don't match", 'Nothing was changed. Try again.');
      return null;
    }
  }
  return password;
}

async function backUp() {
  const password = await askPassword('Back up');
  if (password === null) return;
  busy.value = 'backup';
  try {
    const { path, filename, counts } = await writeBackupFile(password);
    await toast(`Backup has ${describeCounts(counts)}`);
    await shareFile(path, { mime: password ? 'application/octet-stream' : 'application/zip', title: 'Cheap Hunter backup', filename });
  } catch (e: any) {
    await showAlert('Backup failed', String(e?.message ?? e));
  } finally {
    busy.value = null;
  }
}

async function restore() {
  let bytes: Uint8Array;
  try {
    // no type filter: .zip and password-protected .chbk backups (no standard MIME type) can both be picked
    const { files } = await pickFiles('restore', { limit: 1, readData: false });
    if (!files.length) return;
    busy.value = 'restore';
    bytes = await readPicked(files[0]);
  } catch (e: any) {
    busy.value = null;
    if (!canceled(e)) await showAlert('Could not open file', String(e?.message ?? e));
    return;
  }
  try {
    if (isEncryptedBackup(bytes)) {
      const password = await passwordDialog('Password', { message: 'This backup is password protected.', okText: 'Unlock' });
      if (password === null) return;
      bytes = await decryptBackup(bytes, password); // wrong password: throws, nothing changed
    }
    const { backup, counts } = readBackup(bytes);
    // a backup that doesn't say when it was made (damaged or hand-edited) just leaves the date out
    const made = backup.created > 0 ? `Made ${new Date(backup.created).toLocaleString()}: ` : 'This backup has ';
    // damaged items are named before anything is changed, so the choice is made knowing what won't come back
    const damaged = skippedWarning(counts);
    const ok = await confirmDialog(
      'Restore this backup?',
      `${made}${describeCounts(counts)}. ${damaged ? `${damaged} ` : ''}It's added to what's on this phone, and nothing is deleted. Your settings are restored too.`,
      'Restore',
    );
    if (!ok) return;
    // items changed on this phone since the backup was made: restoring the backup's copy would undo those changes
    const diff = await restoreDifferences(backup);
    let keepMine = false;
    if (diff.total) {
      const pick = await choose<'mine' | 'backup'>(
        `${describeDifferences(diff)} on this phone ${diff.total === 1 ? 'is' : 'are'} different from the backup's copy. Which do you want?`,
        [
          { text: 'Keep mine (the changes on this phone)', value: 'mine' },
          { text: "Use the backup's (undo my changes)", value: 'backup', destructive: true },
        ],
      );
      if (!pick) return;
      keepMine = pick === 'mine';
    }
    const restored = await restoreBackup(bytes, '', { keepMine });
    mapBus.bumpData();
    await showAlert('Backup restored', describeRestored(restored));
  } catch (e: any) {
    await showAlert('Restore failed', String(e?.message ?? e));
  } finally {
    busy.value = null;
  }
}

// ---------- automatic backup (Android) ----------
const AUTO_PASSWORD_NOTE =
  "Leave blank for no password. The password isn't saved: a key made from it is kept in the app's private storage so backups can run on their own. You'll need the password to restore, and a forgotten one can't be recovered.";
const autoStatus = computed(() => {
  if (autoBackup.running) return 'Backing up…';
  if (autoBackup.lastError) return autoBackup.lastError;
  if (!autoBackup.lastAt) return 'No backup yet';
  const b = autoBackup.lastBytes;
  const mb = b == null ? '' : b < 1048576 ? ` · ${Math.max(1, Math.round(b / 1024))} KB` : ` · ${(b / 1048576).toFixed(1)} MB`;
  return `Last backup ${new Date(autoBackup.lastAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${mb}`;
});
async function guard(f: () => Promise<unknown>) {
  try {
    await f();
  } catch (e: any) {
    await showAlert('Automatic backup', String(e?.message ?? e));
  }
}
function toggleAuto(on: boolean) {
  return guard(async () => {
    if (!on) return setAutoBackupEnabled(false);
    if (!autoBackup.uri) {
      const password = await askPassword('Next', AUTO_PASSWORD_NOTE);
      if (password === null) return;
      await showAlert(
        'Choose where to save',
        'Next, pick a folder and save the file: phone storage, or a storage app such as Proton Drive, Google Drive, Dropbox or Tresorit. The app replaces this one file each time.',
      );
      if (!(await chooseBackupFile(!!password))) return;
      await setAutoBackupPassword(password || null);
    }
    await setAutoBackupEnabled(true);
  });
}
const changeFile = () => guard(async () => (await chooseBackupFile()) && runAutoBackup(true));
const changeEncryption = () =>
  guard(async () => {
    const password = await askPassword('Next', AUTO_PASSWORD_NOTE);
    if (password === null) return;
    // a new file name that says what's inside (.zip / .chbk)
    await showAlert('Save the backup file again', 'Pick where to save the backup file, so its name matches the new setting. You can delete the old file.');
    if (!(await chooseBackupFile(!!password))) return;
    await setAutoBackupPassword(password || null);
    await runAutoBackup(true);
  });
/** How to show map positions: each choice shows an example (a made-up point), not the format's name. */
const COORD_EXAMPLE = { dd: formatCoord(-92.5, 38.5, 'dd'), dms: formatCoord(-92.5, 38.5, 'dms').split(' ')[0] };
const backUpNow = () => guard(() => runAutoBackup(true));
const stopAuto = () =>
  guard(async () => {
    if (await confirmDialog('Stop automatic backups?', 'The backup file already saved is kept.', 'Stop', true)) await forgetBackupFile();
  });

async function clearCache() {
  await clearBrowseCache(downloads.regions.map((r) => r.bbox));
  mapBus.bumpData();
  stats.value = await storageStats();
  await toast('Space freed: downloaded areas kept');
}
async function deleteTiles() {
  if (await confirmDialog('Delete all map tiles?', 'Land data, spots and tracks are kept. Re-run your offline areas to restore imagery.', 'Delete', true)) {
    await deleteAllTiles();
    await toast('Map tiles deleted');
  }
}
</script>

<template>
  <AppPage title="More">
    <template #actions>
      <button class="help-btn" aria-label="How to: search the help" data-testid="help-button" @click="push('/howto')">
        <MdiIcon name="help-circle-outline" :size="24" />
      </button>
    </template>
    <UiSection title="Hunting">
      <UiRow icon="download-circle-outline" label="Offline maps" sub="Download areas for no-signal use" data-testid="row-offline-maps" @click="push('/downloads')" />
      <UiRow icon="map-marker-multiple-outline" label="Spots" sub="Stands, cameras, sign, photos & notes" data-testid="row-spots" @click="push('/spots')" />
      <UiRow icon="map-marker-path" label="Tracks" sub="Walks you recorded with Record" data-testid="row-tracks" @click="push('/tracks')" />
      <UiRow icon="vector-polygon" label="Areas & lines" sub="Saved from Measure" data-testid="row-areas" @click="push('/areas')" />
      <UiRow icon="account-box-multiple-outline" label="Landowner contacts" sub="Permission requests & status" data-testid="row-contacts" @click="push('/contacts')" />
      <UiRow icon="weather-partly-cloudy" label="Weather" sub="Wind, legal light, sun, moon & solunar" data-testid="row-weather" @click="push('/conditions')" />
      <UiRow icon="paw" label="Forecast" sub="When deer are moving, from your trail cameras (your own CheapHunter Forecast server)" data-testid="row-forecast" @click="push('/forecast')" />
    </UiSection>

    <UiSection title="Help">
      <UiRow icon="help-circle-outline" label="How to…" sub="Search how to do anything · works with no signal" data-testid="row-howto" @click="push('/howto')" />
      <UiRow icon="book-open-outline" label="User guide" sub="Every how-to on one page · opens your browser" data-testid="row-user-guide" @click="openExternal(GUIDE_SITE_URL)" />
    </UiSection>

    <UiSection title="Your data">
      <UiRow
        icon="cloud-upload-outline"
        :label="busy === 'backup' ? 'Backing up…' : 'Back up my data'"
        sub="Spots, photos, tracks, contacts & permission docs in one file. Save it to Drive, iCloud, email…"
        @click="busy || backUp()"
      />
      <div class="pad muted">
        Backups contain your spots, landowner contacts (the names, phones and emails you typed), notes and permission documents. Without a
        password, anyone who gets the file can read them: add a password to protect it, and keep it private. A forgotten password can't be
        recovered.
      </div>
      <UiRow
        icon="cloud-download-outline"
        :label="busy === 'restore' ? 'Restoring…' : 'Restore from a backup'"
        sub="From any phone, Android or iPhone. Merges with what's here."
        @click="busy || restore()"
      />
      <template v-if="autoBackupSupported()">
        <UiRow icon="cloud-sync-outline" label="Automatic backup" sub="When your data changes, to a file on this phone or in a storage app">
          <template #right><UiSwitch :model-value="autoBackup.enabled" label="Automatic backup" @update:model-value="toggleAuto" /></template>
        </UiRow>
        <template v-if="autoBackup.uri">
          <UiRow label="Backup file" :value="autoBackup.fileName ?? 'Chosen'" sub="Tap to choose another" @click="changeFile" />
          <UiRow label="Password" :value="autoBackup.key ? 'On' : 'Off'" sub="Encrypts the file (AES-256)" @click="changeEncryption" />
          <UiRow
            icon="cloud-upload-outline"
            :label="autoBackup.running ? 'Backing up…' : 'Back up now'"
            :sub="autoStatus"
            :class="{ 'auto-err': autoBackup.lastError && !autoBackup.running }"
            @click="autoBackup.running || backUpNow()"
          />
          <UiRow icon="close" label="Stop automatic backups" @click="stopAuto" />
        </template>
        <div class="pad muted">
          Backs up only after you change something (a spot, track, area, contact, permission document or setting): no change, no work. It
          checks when you open or leave the app. The file goes wherever you choose. If that's a storage app, it uploads it under that app's terms.
        </div>
      </template>
      <div v-else class="pad muted">
        Automatic backup is in the Android app. iPhones don't let web apps save files on their own, so use "Back up my data" now and then.
      </div>
      <UiRow icon="file-export-outline" label="Export spots, tracks & areas (GPX)" sub="For other map apps and GPS units" @click="gpx" />
    </UiSection>

    <UiSection title="Units & display">
      <div class="pad opts">
        <div class="muted">Appearance</div>
        <div class="chips">
          <UiChip label="System" :active="settings.appearance === 'system'" @click="setSettings({ appearance: 'system' })" />
          <UiChip label="Light" :active="settings.appearance === 'light'" @click="setSettings({ appearance: 'light' })" />
          <UiChip label="Dark" :active="settings.appearance === 'dark'" @click="setSettings({ appearance: 'dark' })" />
        </div>
        <div class="muted">Units</div>
        <div class="chips">
          <UiChip label="Imperial (ft, mi, ac)" :active="settings.units === 'imperial'" @click="setSettings({ units: 'imperial' })" />
          <UiChip label="Metric" :active="settings.units === 'metric'" @click="setSettings({ units: 'metric' })" />
        </div>
        <!-- an example of each, not the format's name (the stored values stay dd / dms / mgrs) -->
        <div class="muted">How to show map positions</div>
        <div class="chips" data-testid="coord-formats">
          <UiChip :label="COORD_EXAMPLE.dd" :active="settings.coordFormat === 'dd'" @click="setSettings({ coordFormat: 'dd' })" />
          <UiChip :label="COORD_EXAMPLE.dms" :active="settings.coordFormat === 'dms'" @click="setSettings({ coordFormat: 'dms' })" />
          <UiChip label="Military grid" :active="settings.coordFormat === 'mgrs'" @click="setSettings({ coordFormat: 'mgrs' })" />
        </div>
        <div class="muted">Legal shooting light (minutes before sunrise / after sunset)</div>
        <div class="chips">
          <UiChip v-for="m in [0, 15, 30, 45]" :key="m" :label="`${m}`" :active="settings.shootingOffsetMin === m" @click="setSettings({ shootingOffsetMin: m })" />
        </div>
        <div class="muted">Scent cone length</div>
        <div class="chips">
          <UiChip
            v-for="m in [200, 400, 800]"
            :key="m"
            :label="settings.units === 'metric' ? `${m} m` : `~${Math.round((m * 1.094) / 100) * 100} yd`"
            :active="settings.scentConeLengthM === m"
            @click="setSettings({ scentConeLengthM: m })"
          />
        </div>
      </div>
      <UiRow label="Ask before recording a walk" sub="When you tap Record on the map" data-testid="row-ask-record">
        <template #right
          ><UiSwitch :model-value="settings.askBeforeRecording" label="Ask before recording a walk" @update:model-value="setSettings({ askBeforeRecording: $event })"
        /></template>
      </UiRow>
    </UiSection>

    <UiSection title="Data">
      <UiRow icon="database-cog-outline" label="Data sources" sub="States, public land, add your county" @click="push('/sources')" />
      <UiRow label="Keep the land I look at for no-signal use" sub="Land lines you look at online stay on the phone for when you have no signal">
        <template #right
          ><UiSwitch :model-value="settings.autoCache" label="Keep the land I look at for no-signal use" @update:model-value="setSettings({ autoCache: $event })"
        /></template>
      </UiRow>
      <UiRow label="Stored land records" :value="`${(stats.parcels ?? 0).toLocaleString()} parcels · ${(stats.pub ?? 0).toLocaleString()} public`" />
      <UiRow icon="broom" label="Free up space" sub="Forgets land you only looked at. Keeps your downloaded offline areas." @click="clearCache" />
      <UiRow icon="trash-can-outline" label="Delete all offline map tiles" @click="deleteTiles" />
    </UiSection>

    <UiSection title="Legal">
      <UiRow icon="scale-balance" label="Disclaimer & terms" sub="As-is · no guarantees · not a survey · not permission" @click="push('/disclaimer')" />
      <UiRow icon="shield-account-outline" label="Privacy" sub="What leaves your phone" @click="push('/privacy')" />
      <UiRow icon="license" label="Open-source licenses" sub="Libraries, fonts and data credits" @click="push('/licenses')" />
    </UiSection>

    <UiSection title="Support the project">
      <UiRow
        icon="coffee-outline"
        label="Support the project"
        sub="Optional tip on Ko-fi · opens your browser"
        data-testid="row-support"
        @click="openExternal(TIP_URL)"
      />
    </UiSection>
    <p class="muted" style="margin: 8px 16px 16px" data-testid="support-text">{{ TIP_TEXT }} {{ TIP_FINE_PRINT }}</p>

    <p class="muted" style="margin: 16px">
      Cheap Hunter uses free public data: USGS National Map basemaps, USGS PAD-US public lands, state and county parcel records, National Weather Service forecasts and, for a paired trail-cam forecast server, Open-Meteo weather (CC BY 4.0).
      Everything is provided as-is with no guarantee of accuracy: property lines are approximate and not a survey, and records can be out of date or wrong.
      Confirm ownership with the county, always get permission, confirm on the ground, and know your state’s trespass and hunting laws.
    </p>
  </AppPage>
</template>

<style scoped>
.auto-err :deep(.sub) {
  color: var(--ch-danger);
}
.help-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 0;
  background: none;
  color: var(--ch-ink);
}
.opts {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
