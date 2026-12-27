<script setup lang="ts">
/**
 * Settings › Photos, in the new pages: the places the server reads photos from (each with its state and photo count
 * on the right), adding one, which camera each folder is, keeping photos on this server, the SFTP inbox and SD-card
 * import. Removing asks first. A new inbox password is shown once and forgotten when the screen is left.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import SettingRow from '../parts/SettingRow.vue';
import { createPhotosClient, DRIVE_FORMATS, driveLines, gb, storageLine, type Keeping, type Sources, type Storage } from '../photos';

const router = useIonRouter();
const api = createPhotosClient(origin());
const src = ref<Sources | null>(null);
const keep = ref<Keeping | null>(null);
const loading = ref(false);
const error = ref('');
const note = ref('');
const problem = ref('');
/** The storage or connection whose actions are open ('s:1', 'r:name'), and the one being removed. */
const openRow = ref('');
const removing = ref('');
const acceptOk = ref(false);
const driveOpen = ref(false);
const driveFs = ref('exfat');
const busy = ref('');
const newPassword = ref('');
const keyText = ref('');
const addingKey = ref(false);
let open = false;

const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}${/[.!?]$/.test(e.detail) ? '' : '.'}` : explainError(e));

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const [s, k] = await Promise.all([api.sources(), api.keeping()]);
    if (!open) return;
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
  busy.value = key;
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
  acceptOk.value = false;
  openRow.value = openRow.value === key ? '' : key;
  removing.value = '';
  problem.value = '';
};
const storageDo = (s: Storage, what: 'stop' | 'start' | 'default') => run(`${what}:${s.id}`, () => api.storageDo(s.id, what), what === 'stop' ? 'Stopped reading it. Its photos and results stay.' : what === 'start' ? 'Reading it again.' : 'Uploads go there now.');
const removeStorage = (s: Storage, photos: 'keep' | 'remove') => run(`rm:${s.id}`, () => api.removeStorage(s.id, photos), photos === 'remove' ? 'Removed, with its photos’ results. The photos themselves weren’t touched.' : 'Removed. Its results are kept.');
const removeConnection = (name: string) => run(`rmc:${name}`, () => api.removeConnection(name), 'Connection removed.');

async function sftpPassword() {
  if (busy.value) return;
  busy.value = 'sftp-pw';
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
async function addKey() {
  const key = keyText.value.trim();
  if (!key) return void (problem.value = 'Paste the public key first (it starts with ssh-).');
  await run('sftp-key', () => api.sftpAddKey(key), 'Key added.');
  if (!problem.value) (keyText.value = ''), (addingKey.value = false);
}
</script>

<template>
  <AppPage title="Photos">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="photos-error">{{ error }}</p>
    <template v-if="src">
      <p v-if="src.problem" class="warn" role="alert" data-test="photos-problem">{{ src.problem }}</p>
      <p v-if="note" class="said" role="status" data-test="photos-note">{{ note }}</p>

      <UiCols>
        <UiSection title="Where your photos are">
          <template v-for="s in src.storages" :key="s.id">
            <UiRow :label="s.name" :sub="s.where" icon="folder-outline" :icon-color="s.reading && !s.ok ? 'var(--ch-accent)' : undefined" :data-test="`storage-${s.id}`" @click="toggle(`s:${s.id}`)">
              <template #right><span class="val" :class="{ bad: s.reading && !s.ok }">{{ storageLine(s) }}</span></template>
            </UiRow>
            <div v-if="openRow === `s:${s.id}`" class="acts" :data-test="`storage-acts-${s.id}`">
              <div v-if="removing === `s:${s.id}`" class="ask" data-test="storage-ask">
                <p>Stop reading “{{ s.name }}” for good? The photos in it are never touched. What should happen to what the server found in them?</p>
                <div class="btns">
                  <UiButton title="Keep the results" kind="secondary" :loading="busy === `rm:${s.id}`" data-test="storage-remove-keep" @click="removeStorage(s, 'keep')" />
                  <UiButton title="Remove the results too" kind="danger" :disabled="!!busy" data-test="storage-remove-all" @click="removeStorage(s, 'remove')" />
                  <UiButton title="Cancel" kind="ghost" @click="removing = ''" />
                </div>
              </div>
              <div v-else class="btns">
                <UiButton v-if="s.reading" title="Stop reading" kind="secondary" :loading="busy === `stop:${s.id}`" data-test="storage-stop" @click="storageDo(s, 'stop')" />
                <UiButton v-else title="Read it again" :loading="busy === `start:${s.id}`" data-test="storage-start" @click="storageDo(s, 'start')" />
                <UiButton v-if="!s.isDefault && s.writable && s.reading" title="Send uploads here" kind="secondary" :loading="busy === `default:${s.id}`" data-test="storage-default" @click="storageDo(s, 'default')" />
                <UiButton v-if="src.storages.length > 1" title="Remove" kind="ghost" data-test="storage-remove" @click="removing = `s:${s.id}`" />
              </div>
              <p v-if="!s.writable" class="hint">The server can only read this one, so uploads can’t be saved in it.</p>
              <p v-if="problem" class="bad" role="alert" data-test="photos-row-problem">{{ problem }}</p>
            </div>
          </template>
          <UiRow label="Add a place for photos" sub="A folder, your own server, cloud storage or a share link" icon="plus" data-test="photos-add" @click="router.push('/settings/photos/add')" />
          <UiRow label="Folders and cameras" sub="Which camera each folder is, and which folders are read" icon="cctv" data-test="photos-folders" @click="router.push('/settings/photos/folders')" />
        </UiSection>

        <UiSection v-if="src.remotes.length" title="Connections">
          <template v-for="r in src.remotes" :key="r.name">
            <UiRow :label="r.label" :sub="r.problem || (r.connected ? undefined : 'Sign-in not finished')" icon="cloud-sync-outline" :icon-color="r.problem ? 'var(--ch-accent)' : undefined" :data-test="`remote-${r.name}`" @click="toggle(`r:${r.name}`)">
              <template #right><span class="val">{{ r.current ? 'In use' : '' }}</span></template>
            </UiRow>
            <div v-if="openRow === `r:${r.name}`" class="acts">
              <div v-if="r.needsAccept && src.disclaimer" class="ask" data-test="remote-accept">
                <p class="bad">This share link is paused: its warning changed or was never accepted, so no photos are read from it.</p>
                <p class="wt">{{ src.disclaimer.title }}</p>
                <ul class="points"><li v-for="p in src.disclaimer.points" :key="p">{{ p }}</li></ul>
                <label class="yes"><input v-model="acceptOk" type="checkbox" data-test="remote-accept-box" /><span>{{ src.disclaimer.accept }}</span></label>
                <div class="btns">
                  <UiButton title="Accept" :disabled="!acceptOk" :loading="busy === `acc:${r.name}`" data-test="remote-accept-go" @click="run(`acc:${r.name}`, () => api.linkAccept(r.name, src!.disclaimer!.version), 'Accepted: the share link is read again.')" />
                </div>
              </div>
              <div v-if="removing === `r:${r.name}`" class="ask">
                <p>Remove the connection “{{ r.label }}”? Its saved password or sign-in is deleted from this server.</p>
                <div class="btns">
                  <UiButton title="Remove it" kind="danger" :loading="busy === `rmc:${r.name}`" data-test="remote-remove-yes" @click="removeConnection(r.name)" />
                  <UiButton title="Cancel" kind="ghost" @click="removing = ''" />
                </div>
              </div>
              <div v-else class="btns">
                <UiButton v-if="r.connected" title="Choose a folder" kind="secondary" icon="folder-outline" data-test="remote-folder" @click="router.push(`/settings/photos/add?connection=${encodeURIComponent(r.name)}`)" />
                <UiButton v-if="r.kind !== 'other'" :title="r.kind === 'oauth' ? 'Sign in again' : 'Change'" kind="secondary" icon="key-outline" data-test="remote-change" @click="router.push(`/settings/photos/add?change=${encodeURIComponent(r.name)}`)" />
                <UiButton title="Remove" kind="ghost" data-test="remote-remove" @click="removing = `r:${r.name}`" />
              </div>
              <p v-if="r.kind === 'oauth'" class="hint" data-test="remote-app">{{ r.ownApp ? 'Signed in with your own sign-in app.' : 'Signed in with the standard sign-in app.' }}</p>
              <p v-else-if="r.kind === 'other'" class="hint">To change this one, remove it and add it again.</p>
              <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
            </div>
          </template>
        </UiSection>
        <template #more>
          <template v-if="keep">
            <UiSection title="Photos kept on this server">
              <template v-if="keep.drive.present">
                <UiRow label="External drive" :value="keep.drive.label || 'Connected'" :sub="keep.drive.fs || undefined" icon="harddisk" data-test="drive-row" />
                <UiRow label="Room left" :value="keep.drive.free ? (keep.drive.total ? `${gb(keep.drive.free)} of ${gb(keep.drive.total)}` : gb(keep.drive.free)) : keep.free ? gb(keep.free) : '?'" :sub="keep.health || undefined" icon="harddisk" :icon-color="keep.healthOk && !keep.drive.low ? undefined : 'var(--ch-accent)'" data-test="keep-room" />
                <p v-if="keep.drive.low" class="pad bad" role="alert" data-test="drive-low">The drive is almost full. New photos may not fit. Move old ones off it, or use a bigger drive.</p>
              </template>
              <template v-else>
                <UiRow label="Room left" :value="keep.free ? gb(keep.free) : '?'" :sub="keep.drive.model ? `On this server’s own disk (${keep.drive.model})` : 'On this server’s own disk'" icon="harddisk" :icon-color="keep.drive.ownLow ? 'var(--ch-accent)' : undefined" data-test="keep-room" />
                <p v-if="keep.drive.ownLow" class="pad bad" role="alert" data-test="drive-low">Space is low. Add an external drive, or free up space.</p>
                <div class="acts">
                  <div class="btns">
                    <UiButton :title="driveOpen ? 'Close the steps' : keep.drive.pi ? 'Use a USB drive (best on a Raspberry Pi)' : 'Use a USB stick or hard disk'" kind="secondary" icon="harddisk" data-test="drive-steps-open" @click="driveOpen = !driveOpen" />
                  </div>
                  <template v-if="driveOpen">
                    <ol class="steps" data-test="drive-steps">
                      <li>On any computer, rename the drive to <b>CHFPHOTOS</b>. Its photos stay: nothing is erased.</li>
                      <li>Plug it into the server.</li>
                      <li>
                        Pick how the drive is formatted:
                        <select v-model="driveFs" class="wide" aria-label="How the drive is formatted" data-test="drive-fs">
                          <option v-for="f in DRIVE_FORMATS" :key="f.value" :value="f.value">{{ f.label }}</option>
                        </select>
                        Then add these lines to the server’s .env file (in Portainer: the stack’s environment variables):
                        <pre class="env" data-test="drive-env">{{ driveLines(driveFs).join('\n') }}</pre>
                      </li>
                      <li>Restart the server (Portainer: update the stack).</li>
                    </ol>
                    <p class="hint">Not sure how it’s formatted? Windows: right-click the drive, then Properties. Mac: Disk Utility.</p>
                  </template>
                </div>
              </template>
              <div v-if="keep.drive.keepNote" class="acts" data-test="drive-keep">
                <p class="say bad">{{ keep.drive.keepNote }}</p>
                <div v-if="keep.drive.keepHowto" class="btns">
                  <UiButton title="How to keep your photos when you update" kind="secondary" data-test="drive-keep-howto" @click="router.push(`/howto/${keep.drive.keepHowto}`)" />
                </div>
              </div>
              <div v-if="!keep.usesLibrary" class="acts">
                <p class="say">Uploads, the SFTP inbox and SD cards save photos on this server. It isn’t reading that place yet.</p>
                <div class="btns">
                  <UiButton title="Keep photos on this server" :loading="busy === 'keep'" data-test="keep-here" @click="run('keep', api.keepHere, 'The server now reads the photos kept on it.')" />
                </div>
              </div>
            </UiSection>

            <UiSection title="SFTP inbox">
              <SettingRow label="Copy photos to this server at home" sub="From a phone or computer, with an SFTP app. Home network only." :busy="busy === 'sftp'" tappable data-test="sftp-on" @tap="run('sftp', () => api.sftp({ enabled: !keep!.sftp.enabled }), keep!.sftp.enabled ? 'SFTP inbox turned off.' : 'SFTP inbox turned on.')">
                <UiSwitch :model-value="keep.sftp.enabled" label="SFTP inbox" @update:model-value="(on) => run('sftp', () => api.sftp({ enabled: on }), on ? 'SFTP inbox turned on.' : 'SFTP inbox turned off.')" />
              </SettingRow>
              <template v-if="keep.sftp.enabled">
                <UiRow label="Port" :value="String(keep.sftp.port || '?')" icon="server-network" />
                <UiRow label="User name" :value="keep.sftp.user" icon="shield-account-outline" />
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
                      <UiButton title="Cancel" kind="ghost" @click="addingKey = false" />
                    </div>
                  </template>
                  <div v-else class="btns">
                    <UiButton title="Add a key instead of a password" kind="ghost" icon="plus" data-test="sftp-key-open" @click="addingKey = true" />
                  </div>
                  <p v-if="keep.sftp.fingerprint" class="hint">This server’s own key, to compare when your app asks: <span class="fp">{{ keep.sftp.fingerprint }}</span></p>
                  <p v-if="keep.sftp.warning" class="hint">{{ keep.sftp.warning }}</p>
                </div>
              </template>
            </UiSection>

            <UiSection title="SD-card import">
              <SettingRow v-if="keep.sd.supported" label="Copy photos from a camera’s SD card" sub="Put the card into this server and it copies the photos." :busy="busy === 'sd'" tappable data-test="sd-on" @tap="run('sd', () => api.sd(!keep!.sd.enabled), keep!.sd.enabled ? 'SD-card import turned off.' : 'SD-card import turned on.')">
                <UiSwitch :model-value="keep.sd.enabled" label="SD-card import" @update:model-value="(on) => run('sd', () => api.sd(on), on ? 'SD-card import turned on.' : 'SD-card import turned off.')" />
              </SettingRow>
              <p v-else class="pad" data-test="sd-off">{{ keep.sd.reason || 'This server can’t read SD cards.' }}</p>
              <div v-for="c in keep.sd.cards" :key="c.key" class="keyrow" data-test="sd-card">
                <div class="keybody">{{ c.label }}</div>
                <button class="rm" type="button" :aria-label="`Forget the card ${c.label}`" @click="run(`card:${c.key}`, () => api.sdForget(c.key), 'Card forgotten: it asks for its camera next time.')">Forget</button>
              </div>
            </UiSection>
            <p v-if="problem && !openRow" class="err" role="alert" data-test="photos-problem-line">{{ problem }}</p>
          </template>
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
.ask p,
.steps {
  margin: 10px 0;
  padding-left: 22px;
  font-size: 14px;
}
.steps li {
  margin-bottom: 8px;
}
.wide {
  display: block;
  width: 100%;
  margin: 6px 0;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.env {
  margin: 6px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--ch-control);
  font-size: 13px;
  overflow-x: auto;
  user-select: all;
}
.wt {
  font-weight: 600;
}
.points {
  margin: 0 0 10px;
  padding-left: 20px;
  font-size: 13px;
  color: var(--ch-sub);
}
.yes {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 0 0 10px;
  font-size: 14px;
}
.yes input {
  margin-top: 3px;
}
.say {
  margin: 0 0 12px;
  font-size: 14px;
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
</style>
