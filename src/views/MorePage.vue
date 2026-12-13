<script setup lang="ts">
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { onIonViewWillEnter } from '@ionic/vue';
import { ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { confirmDialog, passwordDialog, showAlert, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { decryptBackup, describeCounts, isEncryptedBackup, readBackup, restoreBackup, writeBackupFile } from '../lib/backup';
import { deleteAllTiles } from '../lib/basemaps';
import { storageStats } from '../lib/db';
import { clearBrowseCache } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { exportGpx } from '../lib/markups';
import { readPicked } from '../lib/platform/files';
import { shareFile } from '../lib/platform/share';
import { downloads } from '../lib/regions';
import { setSettings, settings } from '../lib/settings';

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
const cancelled = (e: any) => /cancel/i.test(String(e?.message ?? e));

async function backUp() {
  const password = await passwordDialog('Password (optional)', {
    message: "Leave blank for no password. A forgotten password can't be recovered.",
    placeholder: 'No password',
    okText: 'Back up',
  });
  if (password === null) return;
  if (password) {
    const again = await passwordDialog('Confirm password', { placeholder: 'Type it again', okText: 'Back up' });
    if (again === null) return;
    if (again !== password) {
      await showAlert("Passwords don't match", 'No backup was made. Try again.');
      return;
    }
  }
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
    const { files } = await FilePicker.pickFiles({ limit: 1, readData: false });
    if (!files.length) return;
    busy.value = 'restore';
    bytes = await readPicked(files[0]);
  } catch (e: any) {
    busy.value = null;
    if (!cancelled(e)) await showAlert('Could not open file', String(e?.message ?? e));
    return;
  }
  try {
    if (isEncryptedBackup(bytes)) {
      const password = await passwordDialog('Password', { message: 'This backup is password protected.', okText: 'Unlock' });
      if (password === null) return;
      bytes = await decryptBackup(bytes, password); // wrong password: throws, nothing changed
    }
    const { backup, counts } = readBackup(bytes);
    const made = new Date(backup.created).toLocaleString();
    const ok = await confirmDialog(
      'Restore this backup?',
      `Made ${made}: ${describeCounts(counts)}. It's merged with what's on this phone: matching items are replaced by the backup's copy, nothing else is deleted. Your settings are restored too.`,
      'Restore',
    );
    if (!ok) return;
    const restored = await restoreBackup(bytes);
    mapBus.bumpData();
    await showAlert('Backup restored', `Restored ${describeCounts(restored)}.`);
  } catch (e: any) {
    await showAlert('Restore failed', String(e?.message ?? e));
  } finally {
    busy.value = null;
  }
}

async function clearCache() {
  await clearBrowseCache(downloads.regions.map((r) => r.bbox));
  mapBus.bumpData();
  stats.value = await storageStats();
  await toast('Browsing cache cleared');
}
async function deleteTiles() {
  if (await confirmDialog('Delete all map tiles?', 'Land data, waypoints and tracks are kept. Re-run your offline areas to restore imagery.', 'Delete', true)) {
    await deleteAllTiles();
    await toast('Map tiles deleted');
  }
}
</script>

<template>
  <AppPage title="Settings & Tools">
    <UiSection title="Hunt tools">
      <UiRow icon="account-box-multiple-outline" label="Landowner contacts" sub="Permission requests & status" @click="push('/contacts')" />
      <UiRow icon="map-marker-multiple-outline" label="Waypoints" @click="push('/waypoints')" />
      <UiRow icon="map-marker-path" label="Tracks" @click="push('/tracks')" />
      <UiRow icon="weather-partly-cloudy" label="Hunt conditions" sub="Wind, sun, moon & solunar" @click="push('/conditions')" />
      <UiRow icon="download-circle-outline" label="Offline areas" @click="push('/downloads')" />
    </UiSection>

    <UiSection title="Your data">
      <UiRow
        icon="cloud-upload-outline"
        :label="busy === 'backup' ? 'Backing up…' : 'Back up my data'"
        sub="Waypoints, photos, tracks, contacts & permission docs in one file. Save it to Drive, iCloud, email…"
        @click="busy || backUp()"
      />
      <div class="pad muted">
        Backups contain your waypoints, contacts and permission documents. Add a password to protect the file, and keep it private. A
        forgotten password can't be recovered.
      </div>
      <UiRow
        icon="cloud-download-outline"
        :label="busy === 'restore' ? 'Restoring…' : 'Restore from a backup'"
        sub="From any phone, Android or iPhone. Merges with what's here."
        @click="busy || restore()"
      />
      <UiRow icon="file-export-outline" label="Export waypoints, tracks & areas (GPX)" sub="For other map apps and GPS units" @click="gpx" />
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
        <div class="muted">Coordinates</div>
        <div class="chips">
          <UiChip label="Decimal" :active="settings.coordFormat === 'dd'" @click="setSettings({ coordFormat: 'dd' })" />
          <UiChip label="Deg Min Sec" :active="settings.coordFormat === 'dms'" @click="setSettings({ coordFormat: 'dms' })" />
          <UiChip label="MGRS" :active="settings.coordFormat === 'mgrs'" @click="setSettings({ coordFormat: 'mgrs' })" />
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
            :label="settings.units === 'metric' ? `${m} m` : `${Math.round(m * 1.094)} yd`"
            :active="settings.scentConeLengthM === m"
            @click="setSettings({ scentConeLengthM: m })"
          />
        </div>
      </div>
    </UiSection>

    <UiSection title="Data">
      <UiRow icon="database-cog-outline" label="Data sources" sub="States, public land, add your county" @click="push('/sources')" />
      <UiRow label="Save land data while browsing" sub="Areas you view online stay available offline">
        <template #right><UiSwitch :model-value="settings.autoCache" label="Save land data while browsing" @update:model-value="setSettings({ autoCache: $event })" /></template>
      </UiRow>
      <UiRow label="Stored land records" :value="`${(stats.parcels ?? 0).toLocaleString()} parcels · ${(stats.pub ?? 0).toLocaleString()} public`" />
      <UiRow icon="broom" label="Clear browsing cache" sub="Keeps your downloaded offline areas" @click="clearCache" />
      <UiRow icon="trash-can-outline" label="Delete all offline map tiles" @click="deleteTiles" />
    </UiSection>

    <UiSection title="Legal">
      <UiRow icon="scale-balance" label="Disclaimer & terms" sub="As-is · no guarantees · not a survey · not permission" @click="push('/disclaimer')" />
      <UiRow icon="shield-account-outline" label="Privacy" sub="What leaves your phone" @click="push('/privacy')" />
      <UiRow icon="license" label="Open-source licenses" sub="Libraries, fonts and data credits" @click="push('/licenses')" />
    </UiSection>

    <p class="muted" style="margin: 16px">
      Cheap Hunter uses free public data: USGS National Map basemaps, USGS PAD-US public lands, state and county parcel records, and National Weather Service forecasts.
      Everything is provided as-is with no guarantee of accuracy: property lines are approximate and not a survey, and records can be out of date or wrong.
      Confirm ownership with the county, always get permission, confirm on the ground, and know your state’s trespass and hunting laws.
    </p>
  </AppPage>
</template>

<style scoped>
.opts {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
