<script setup lang="ts">
/**
 * Settings › Photos & storage: everything about where photos are and how they get here, on one screen. The storages the
 * server reads (each with its server, state and photo count; a tap opens its connection's Change, folder and Remove),
 * the ways to add photos (upload, SFTP inbox, SD cards), copies running and done, and this server's own disk.
 * Removing asks first. A new inbox password is shown once and forgotten when the screen is left.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, ref } from 'vue';
import ImportCopies from '../../components/ImportCopies.vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import MdiIcon from '../../components/ui/MdiIcon.vue';
import { toast } from '../../composables/dialogs';
import { useImportWatcher } from '../../composables/importWatch';
import { useUnsaved } from '../../composables/unsaved';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { copyText } from '../../lib/platform/share';
import { origin } from '../host';
import ConnectionActions from '../parts/ConnectionActions.vue';
import DriveSteps from '../parts/DriveSteps.vue';
import SettingRow from '../parts/SettingRow.vue';
import { createPhotosClient, gb, storageLine, type Keeping, type Sources, type Storage } from '../photos';

const router = useIonRouter();
const api = createPhotosClient(origin());
const src = ref<Sources | null>(null);
const keep = ref<Keeping | null>(null);
const loading = ref(false);
const error = ref('');
const note = ref('');
const problem = ref('');
/** The storage or connection whose actions are open ('s:1', 'r:name'), and the storage being removed. */
const openRow = ref('');
const removing = ref('');
const driveOpen = ref(false);
const busy = ref('');
const newPassword = ref('');
const keyText = ref('');
const addingKey = ref(false);
let open = false;
/** What the last change was about: a storage's or connection's problem is said in its row, the others' under their section. */
const about = ref('');
const { state: copies } = useImportWatcher();

const current = computed(() => src.value?.storages.find((s) => s.isDefault) ?? null);
const remoteOf = (s: Storage) => src.value?.remotes.find((r) => r.name === s.remote) ?? null;
/** Saved connections no storage reads through: a connection in use is on its storage's row. */
const spare = computed(() => src.value?.remotes.filter((r) => !src.value!.storages.some((s) => s.remote === r.name)) ?? []);
const rowProblem = computed(() => (/^(stop|start|default|rm|rmc|acc):/.test(about.value) ? problem.value : ''));
const otherProblem = computed(() => (rowProblem.value ? '' : problem.value));
const host = new URL(origin()).hostname;
async function copy(what: string, value: string) {
  await copyText(value);
  await toast(`${what} copied`);
}

const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}${/[.!?]$/.test(e.detail) ? '' : '.'}` : explainError(e));

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const [s, k] = await Promise.all([api.sources(), api.keeping()]);
    if (!open) return;
    // the only place there is: its server and how to change it show without a tap
    if (!src.value && s.storages.length === 1) openRow.value = `s:${s.storages[0].id}`;
    src.value = s;
    keep.value = k;
    error.value = '';
  } catch (e) {
    if (!quiet || !src.value) error.value = explainError(e);
  } finally {
    loading.value = false;
  }
}
onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  newPassword.value = '';
  keyText.value = '';
  removing.value = '';
});

/** One change at a time: a small spinner on that button, the answer said in one line, the lists read again. */
async function run(key: string, fn: () => Promise<unknown>, done: string) {
  if (busy.value) return;
  busy.value = about.value = key;
  problem.value = '';
  note.value = '';
  try {
    await fn();
    note.value = done;
    removing.value = '';
    await load(true);
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
const toggle = (key: string) => {
  openRow.value = openRow.value === key ? '' : key;
  removing.value = '';
  problem.value = '';
};
const storageDo = (s: Storage, what: 'stop' | 'start' | 'default') => run(`${what}:${s.id}`, () => api.storageDo(s.id, what), what === 'stop' ? 'Stopped reading it. Its photos and results stay.' : what === 'start' ? 'Reading it again.' : 'It’s the default storage now: uploads go there.');
const removeStorage = (s: Storage, photos: 'keep' | 'remove') => run(`rm:${s.id}`, () => api.removeStorage(s.id, photos), photos === 'remove' ? 'Removed, with its photos’ results. The photos themselves weren’t touched.' : 'Removed. Its results are kept.');
const acceptLink = (name: string) => run(`acc:${name}`, () => api.linkAccept(name, src.value!.disclaimer!.version), 'Accepted: the share link is read again.');
const removeConnection = (name: string) => run(`rmc:${name}`, () => api.removeConnection(name), 'Connection removed.');

/** The inbox on or off. Turned on for the first time, its password comes with the answer: shown once, like a new one. */
const sftpSwitch = (on: boolean) => run('sftp', async () => (newPassword.value = (await api.sftp({ enabled: on })) || ''), on ? 'SFTP inbox turned on.' : 'SFTP inbox turned off.');

async function sftpPassword() {
  if (busy.value) return;
  busy.value = about.value = 'sftp-pw';
  problem.value = '';
  try {
    newPassword.value = await api.sftpPassword();
    await load(true);
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
useUnsaved(() => addingKey.value && !!keyText.value.trim(), () => (keyText.value = ''));
async function addKey() {
  const key = keyText.value.trim();
  about.value = 'sftp-key';
  if (!key) return void (problem.value = 'Paste the public key first (it starts with ssh-).');
  await run('sftp-key', () => api.sftpAddKey(key), 'Key added.');
  if (!problem.value) (keyText.value = ''), (addingKey.value = false);
}
</script>

<template>
  <AppPage title="Photos & storage">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="photos-error">{{ error }}</p>
    <template v-if="src">
      <p v-if="src.problem" class="warn" role="alert" data-test="photos-problem">{{ src.problem }}</p>
      <p v-if="note" class="said" role="status" data-test="photos-note">{{ note }}</p>

      <UiCols>
        <UiSection title="Where your photos are">
          <p v-if="src.linkReminder" class="hint in" data-test="link-reminder">{{ src.linkReminder }}</p>
          <template v-for="s in src.storages" :key="s.id">
            <UiRow :label="s.name" :sub="[s.where, s.detail].filter(Boolean).join(' · ')" icon="folder-outline" :icon-color="s.reading && !s.ok ? 'var(--ch-accent)' : undefined" :data-test="`storage-${s.id}`" @click="toggle(`s:${s.id}`)">
              <template #right><span class="val" :class="{ bad: s.reading && !s.ok }">{{ storageLine(s) }}</span><MdiIcon name="chevron-right" class="chev" :class="{ down: openRow === `s:${s.id}` }" :size="20" color="var(--ch-sub)" /></template>
            </UiRow>
            <div v-if="openRow === `s:${s.id}`" class="acts" :data-test="`storage-acts-${s.id}`">
              <ConnectionActions v-if="remoteOf(s) && removing !== `s:${s.id}`" :remote="remoteOf(s)!" :disclaimer="src.disclaimer" :busy="busy" :removable="!!remoteOf(s)!.problem && s.isDefault" @accept="acceptLink(remoteOf(s)!.name)" @remove="removeConnection(remoteOf(s)!.name)" />
              <div v-if="removing === `s:${s.id}`" class="ask" data-test="storage-ask">
                <p>Stop reading “{{ s.name }}” for good? The photos in it are never touched. What should happen to what the server found in them?</p>
                <div class="btns">
                  <UiButton title="Keep the results" kind="secondary" :loading="busy === `rm:${s.id}`" data-test="storage-remove-keep" @click="removeStorage(s, 'keep')" />
                  <UiButton title="Remove the results too" kind="danger" :disabled="!!busy" data-test="storage-remove-all" @click="removeStorage(s, 'remove')" />
                  <UiButton title="Cancel" kind="ghost" @click="removing = ''" />
                </div>
              </div>
              <div v-else class="btns top">
                <UiButton v-if="s.reading" title="Stop reading" kind="secondary" :loading="busy === `stop:${s.id}`" data-test="storage-stop" @click="storageDo(s, 'stop')" />
                <UiButton v-else title="Read it again" :loading="busy === `start:${s.id}`" data-test="storage-start" @click="storageDo(s, 'start')" />
              <UiButton v-if="!s.isDefault && s.writable && s.reading" title="Make it the default storage" kind="secondary" :loading="busy === `default:${s.id}`" data-test="storage-default" @click="storageDo(s, 'default')" />
                <UiButton v-if="src.storages.length > 1" title="Remove this storage" kind="ghost" data-test="storage-remove" @click="removing = `s:${s.id}`" />
              </div>
              <p v-if="!s.writable" class="hint">The server can only read this one, so uploads can’t be saved in it.</p>
              <p v-if="rowProblem" class="bad" role="alert" data-test="photos-row-problem">{{ rowProblem }}</p>
            </div>
          </template>
          <UiRow label="Add photo storage" sub="A folder, your own server, cloud storage or a share link" icon="plus" data-test="photos-add" @click="router.push('/settings/photos/add')" />
          <UiRow label="Folders and cameras" sub="Which camera each folder is, and which folders are read" icon="cctv" data-test="photos-folders" @click="router.push('/settings/photos/folders')" />
        </UiSection>

        <UiSection v-if="spare.length" title="Saved connections, not in use">
          <template v-for="r in spare" :key="r.name">
            <UiRow :label="r.label" :sub="r.problem || (r.connected ? 'No photos are read through it' : 'Sign-in not finished')" icon="cloud-sync-outline" :icon-color="r.problem ? 'var(--ch-accent)' : undefined" :data-test="`remote-${r.name}`" @click="toggle(`r:${r.name}`)">
              <template #right><MdiIcon name="chevron-right" class="chev" :class="{ down: openRow === `r:${r.name}` }" :size="20" color="var(--ch-sub)" /></template>
            </UiRow>
            <div v-if="openRow === `r:${r.name}`" class="acts">
              <ConnectionActions :remote="r" :disclaimer="src.disclaimer" :busy="busy" removable @accept="acceptLink(r.name)" @remove="removeConnection(r.name)" />
              <p v-if="rowProblem" class="bad" role="alert">{{ rowProblem }}</p>
            </div>
          </template>
        </UiSection>

        <UiSection v-if="keep" title="This server’s disk">
              <template v-if="keep.drive.present">
            <UiRow label="Drive" :value="keep.drive.label || 'Connected'" :sub="keep.drive.fs || undefined" icon="harddisk" data-test="drive-row" />
            <UiRow label="Free space" :value="keep.drive.free ? (keep.drive.total ? `${gb(keep.drive.free)} of ${gb(keep.drive.total)}` : gb(keep.drive.free)) : keep.free ? gb(keep.free) : '?'" :sub="keep.health || undefined" icon="harddisk" :icon-color="keep.healthOk && !keep.drive.low ? undefined : 'var(--ch-accent)'" data-test="keep-room" />
                <p v-if="keep.drive.low" class="pad bad" role="alert" data-test="drive-low">The drive is almost full. New photos may not fit. Move old ones off it, or use a bigger drive.</p>
              </template>
              <template v-else>
            <UiRow label="Free space" :value="keep.free ? gb(keep.free) : '?'" :sub="keep.drive.model ? `On this server’s own disk (${keep.drive.model})` : 'On this server’s own disk'" icon="harddisk" :icon-color="keep.drive.ownLow ? 'var(--ch-accent)' : undefined" data-test="keep-room" />
            <p v-if="keep.drive.ownLow" class="pad bad" role="alert" data-test="drive-low">Space is low. Add a drive, or free up space.</p>
                <div class="acts">
                  <div class="btns">
                <UiButton :title="driveOpen ? 'Close the steps' : keep.drive.pi ? 'Use a USB drive (best on a Raspberry Pi)' : 'Use a USB flash drive or hard drive'" kind="secondary" icon="harddisk" data-test="drive-steps-open" @click="driveOpen = !driveOpen" />
                  </div>
              <DriveSteps v-if="driveOpen" />
                </div>
              </template>
              <div v-if="keep.drive.keepNote" class="acts" data-test="drive-keep">
                <p class="say" :class="{ bad: keep.drive.keepRisk }">{{ keep.drive.keepNote }}</p>
                <div v-if="keep.drive.keepHowto" class="btns">
                  <UiButton title="How to keep your photos when you update" kind="secondary" data-test="drive-keep-howto" @click="router.push(`/howto/${keep.drive.keepHowto}`)" />
                </div>
              </div>
              <div v-if="!keep.usesLibrary" class="acts" data-test="keep-where">
                <p class="say">
                  <template v-if="current?.writable">Uploads, the SFTP inbox and SD cards go to your default storage ({{ current.name }}), not to this disk.</template>
                  <template v-else-if="current">The server can only read your default storage ({{ current.name }}), so uploads, the SFTP inbox and SD cards can’t be saved in it. Keep them on this disk instead; your photos there are still read.</template>
                  <template v-else>No storage is set up yet. Uploads, the SFTP inbox and SD cards can be kept on this disk.</template>
                </p>
                <div class="btns">
                  <UiButton :title="current?.writable ? 'Keep uploads on this server instead' : 'Keep uploads on this server'" :kind="current?.writable ? 'secondary' : 'primary'" :loading="busy === 'keep'" data-test="keep-here" @click="run('keep', api.keepHere, 'The server now reads the photos kept on it.')" />
                </div>
              </div>
        </UiSection>
        <template #more>
          <UiSection title="Add photos">
            <UiRow label="Upload photos" sub="From this computer or phone" icon="upload" data-test="photos-upload" @click="router.push('/forecast/upload')" />
            <template v-if="keep">
              <SettingRow label="SFTP inbox" sub="A folder on this server to copy photos into from a phone or computer at home, with an SFTP app. Not the same as SFTP storage." :busy="busy === 'sftp'" tappable data-test="sftp-on" @tap="sftpSwitch(!keep!.sftp.enabled)">
                <UiSwitch :model-value="keep.sftp.enabled" label="SFTP inbox" @update:model-value="sftpSwitch" />
              </SettingRow>
              <template v-if="keep.sftp.enabled">
                <UiRow label="Address" :value="host" icon="server-network" data-test="sftp-host"><template #right><button class="copy" type="button" aria-label="Copy the address" @click="copy('Address', host)"><MdiIcon name="content-copy" :size="18" /></button></template></UiRow>
                <UiRow label="Port" :value="String(keep.sftp.port || '?')" icon="server-network"><template #right><button class="copy" type="button" aria-label="Copy the port" @click="copy('Port', String(keep!.sftp.port))"><MdiIcon name="content-copy" :size="18" /></button></template></UiRow>
                <UiRow label="User name" :value="keep.sftp.user" icon="shield-account-outline"><template #right><button class="copy" type="button" aria-label="Copy the user name" @click="copy('User name', keep!.sftp.user)"><MdiIcon name="content-copy" :size="18" /></button></template></UiRow>
                <UiRow label="Password" :value="keep.sftp.hasPassword ? 'Set' : 'None'" icon="key-outline" data-test="sftp-pw" />
                <div class="acts">
                  <p v-if="newPassword" class="once" data-test="sftp-newpw">Your new password, shown once: <code>{{ newPassword }}</code></p>
                  <p v-if="keep.sftp.error" class="bad" role="alert">{{ keep.sftp.error }}</p>
                  <div class="btns">
                    <UiButton :title="keep.sftp.hasPassword ? 'New password' : 'Make a password'" kind="secondary" :loading="busy === 'sftp-pw'" data-test="sftp-newpw-go" @click="sftpPassword" />
                    <UiButton v-if="keep.sftp.hasPassword && keep.sftp.keys.length" title="Turn the password off" kind="ghost" :loading="busy === 'sftp-nopw'" data-test="sftp-nopw" @click="run('sftp-nopw', api.sftpNoPassword, 'Password turned off: key sign-in only.')" />
                  </div>
                </div>
                <div v-for="k in keep.sftp.keys" :key="k.fingerprint" class="keyrow" data-test="sftp-key">
                  <div class="keybody">
                    <div>{{ k.label }}</div>
                    <div class="hint fp">{{ k.fingerprint }}</div>
                  </div>
                  <button class="rm" type="button" :aria-label="`Remove the key ${k.label}`" @click="run(`key:${k.fingerprint}`, () => api.sftpRemoveKey(k.fingerprint), 'Key removed.')">Remove</button>
                </div>
                <div class="acts">
                  <template v-if="addingKey">
                    <textarea v-model="keyText" class="ch-input key" rows="3" spellcheck="false" autocapitalize="off" aria-label="Public key" placeholder="ssh-ed25519 AAAA…" data-test="sftp-key-text" />
                    <div class="btns top">
                      <UiButton title="Add the key" :loading="busy === 'sftp-key'" data-test="sftp-key-add" @click="addKey" />
                      <UiButton title="Cancel" kind="ghost" @click="(addingKey = false), (keyText = '')" />
                    </div>
                  </template>
                  <div v-else class="btns">
                    <UiButton title="Add a key instead of a password" kind="ghost" icon="plus" data-test="sftp-key-open" @click="addingKey = true" />
                  </div>
                  <p v-if="keep.sftp.fingerprint" class="hint">This server’s own key, to compare when your app asks: <span class="fp">{{ keep.sftp.fingerprint }}</span></p>
                  <p v-if="keep.sftp.warning" class="hint">{{ keep.sftp.warning }}</p>
                </div>
              </template>
          <SettingRow v-if="keep.sd.supported" label="SD card import" sub="Plug a camera’s SD card into the server and it copies the photos." :busy="busy === 'sd'" tappable data-test="sd-on" @tap="run('sd', () => api.sd(!keep!.sd.enabled), keep!.sd.enabled ? 'SD card import turned off.' : 'SD card import turned on.')">
            <UiSwitch :model-value="keep.sd.enabled" label="SD card import" @update:model-value="(on) => run('sd', () => api.sd(on), on ? 'SD card import turned on.' : 'SD card import turned off.')" />
              </SettingRow>
              <UiRow v-else label="SD card import" :sub="keep.sd.reason || 'This server can’t read SD cards.'" value="Not available" data-test="sd-off" />
              <div v-for="c in keep.sd.cards" :key="c.key" class="keyrow" data-test="sd-card">
                <div class="keybody">{{ c.label }}</div>
                <button class="rm" type="button" :aria-label="`Forget the card ${c.label}`" @click="run(`card:${c.key}`, () => api.sdForget(c.key), 'Card forgotten: it asks for its camera next time.')">Forget</button>
              </div>
            </template>
          </UiSection>
          <p v-if="otherProblem" class="err" role="alert" data-test="photos-problem-line">{{ otherProblem }}</p>
          <ImportCopies :state="copies" idle="Nothing copying right now." />
        </template>
      </UiCols>
    </template>
  </AppPage>
</template>

<style scoped>
.err,
.warn,
.said {
  margin: 12px 20px 0;
  font-size: 14px;
}
.err {
  color: var(--ch-danger);
}
.warn {
  color: var(--ch-accent);
}
.val {
  font-size: 13px;
  color: var(--ch-sub);
  text-align: right;
  max-width: 44vw;
}
.val.bad,
.bad {
  color: var(--ch-danger);
}
.acts {
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
  background: var(--ch-soft);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.btns.top {
  margin-top: 10px;
}
.ask p {
  margin: 10px 0;
  font-size: 14px;
}
.say {
  margin: 0 0 12px;
  font-size: 14px;
}
.hint.in {
  padding: 0 14px 10px;
}
.hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.acts .bad {
  margin: 10px 0 0;
  font-size: 14px;
}
.once {
  margin: 0 0 12px;
  font-size: 14px;
}
.once code,
.fp {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  overflow-wrap: anywhere;
  user-select: all;
}
.keyrow {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 14px;
}
.keybody {
  flex: 1;
  min-width: 0;
}
.keyrow .hint {
  margin: 2px 0 0;
}
.rm {
  flex: none;
  padding: 7px 12px;
  border: 1px solid var(--ch-line);
  border-radius: 8px;
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
}
.key {
  width: 100%;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px;
}
.pad {
  margin: 0;
  padding: 12px 14px;
  font-size: 14px;
  color: var(--ch-sub);
}
.spin {
  width: 18px;
  height: 18px;
  margin: 0 14px;
  border-radius: 50%;
  border: 2px solid var(--ch-line);
  border-top-color: var(--ch-brand);
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.chev {
  flex: none;
  transition: transform 0.15s ease;
}
.chev.down {
  transform: rotate(90deg);
}
.copy {
  border: 0;
  background: none;
  color: var(--ch-sub);
  /* a 44 px target around the 18 px icon; the negative margin keeps the row's height */
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  margin: -12px -10px -12px 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
</style>
