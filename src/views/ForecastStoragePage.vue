<script setup lang="ts">
// Photos & storage on the paired forecast server (admin access key only): its drive, its SFTP inbox, SD-card auto-import,
// and photo copies in progress, live while this screen is open. Text and numbers only, never photos, and none of it
// is saved on the phone. A share key gets a note and nothing is asked of the server.
import { computed, onMounted, ref, watch } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiCols from '../components/ui/UiCols.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert, toast } from '../composables/dialogs';
import { useImportWatcher } from '../composables/importWatch';
import { useNav } from '../composables/nav';
import { explainError, forecastServer, isHosted, loadPairing, thisDevice } from '../lib/forecastServer';
import { copyText } from '../lib/platform/share';
import {
  autoImportText, cancelImport, canCancel, filesText, fmtBytes, needsCamera, pickCardCamera, recentFilesText, percent, progress, speedText, stateText, usedShare, type Import,
} from '../lib/serverStorage';
import { cameraLabels, cameraProblem, existingCamera, getUploadInfo, type UploadInfo } from '../lib/serverUpload';

const { push } = useNav();
const hosted = isHosted();
/** Where the inbox and the SD card import are turned on: the app's Server settings, or this page's own Settings. */
const panel = hosted ? 'in Settings › Photos' : "on the server's web page";
const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');
const { state } = useImportWatcher({ withStorage: true });

onMounted(() => {
  if (!forecastServer.loaded) void loadPairing();
});

const storage = computed(() => state.storage);
const drive = computed(() => storage.value?.drive ?? null);
const used = computed(() => (drive.value ? usedShare(drive.value) : null));
const sftp = computed(() => storage.value?.sftp ?? null);
const auto = computed(() => (storage.value ? autoImportText(storage.value.auto_import, panel) : null));
/** The host to connect to by SFTP: the same name or address the app uses for the server. */
const host = computed(() => {
  try {
    return pairing.value ? new URL(pairing.value.url).hostname : null;
  } catch {
    return null;
  }
});
const active = computed(() => state.active);
const activeShare = computed(() => (active.value ? progress(active.value) : null));
const canceling = ref(false);

function source(i: Import): string {
  if (i.source === 'sftp') return 'SFTP inbox';
  if (i.source === 'upload') return ['Uploaded photos', i.camera].filter(Boolean).join(' · ');
  return [i.card_label ? `Card ${i.card_label}` : 'SD card', i.camera].filter(Boolean).join(' · ');
}
function when(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function recentSub(i: Import): string {
  return [source(i), when(i.finished_at ?? i.started_at), recentFilesText(i)].filter(Boolean).join(' · ');
}

// ---- a card seen for the first time: which camera is it from? Asked once, then that card is copied by itself.
const NEW = '\u0000new';
const asking = computed(() => (active.value && needsCamera(active.value) ? active.value.id : null));
const cams = ref<UploadInfo['cameras']>([]);
const labels = computed(() => cameraLabels(cams.value));
const camera = ref('');
const newCamera = ref('');
const cameraError = ref('');
const picking = ref(false);
watch(
  asking,
  async (id) => {
    camera.value = newCamera.value = cameraError.value = '';
    if (!id) return;
    try {
      cams.value = (await getUploadInfo()).cameras;
    } catch {
      cams.value = []; // the name can still be typed
    }
    if (!cams.value.length) camera.value = NEW;
  },
  { immediate: true },
);
async function startCopy() {
  const id = asking.value;
  if (!id || picking.value) return;
  const typed = newCamera.value.replace(/\s+/g, ' ').trim();
  if (!camera.value) return void (cameraError.value = 'Pick the camera this card is from.');
  const known = camera.value === NEW ? existingCamera(typed, cams.value)?.camera : camera.value;
  const wrong = known ? null : cameraProblem(typed);
  if (wrong) return void (cameraError.value = wrong);
  cameraError.value = '';
  picking.value = true;
  try {
    await pickCardCamera(id, known ?? typed);
    // the stream says so too, a moment later: the question goes at once
    if (state.active?.id === id) state.active = { ...state.active, camera: known ?? typed };
    await toast('Copying the card');
  } catch (e) {
    cameraError.value = explainError(e);
  } finally {
    picking.value = false;
  }
}

async function copy(what: string, text: string | number | null | undefined) {
  if (text === null || text === undefined || text === '') return;
  await copyText(String(text));
  await toast(`${what} copied`);
}

async function cancel() {
  const i = active.value;
  if (!i || canceling.value) return;
  const ok = await confirmDialog(
    'Stop copying?',
    'Photos already copied stay on the drive. The rest stay on the card (or in the inbox), so you can copy them later.',
    'Stop copying',
    true,
  );
  if (!ok) return;
  canceling.value = true;
  try {
    await cancelImport(i.id);
    await toast('Stopping…');
  } catch (e) {
    await showAlert("Couldn't stop it", explainError(e));
  } finally {
    canceling.value = false;
  }
}
</script>

<template>
  <AppPage title="Photos & storage">
    <!-- no server (after Disconnect, or an old link): say so with the way to connect, not a dead end (A11) -->
    <div v-if="!pairing" class="pad muted" data-test="not-paired">
      No forecast server paired.
      <UiButton title="Connect a server" icon="qrcode-scan" data-test="connect-server" style="margin-top: 12px" @click="push('/forecast/pair')" />
    </div>
    <div v-else-if="!admin" class="pad muted">Only the server's admin access key can see its storage. Ask the server's owner.</div>
    <template v-else>
      <div v-if="state.phase === 'unsupported'" class="banner warn" data-test="unsupported">{{ state.error }}</div>
      <div v-else-if="state.phase === 'refused'" class="banner bad">
        {{ state.error }}
        <UiButton title="Pair again" kind="secondary" icon="qrcode-scan" @click="push('/forecast/pair')" />
      </div>
      <template v-else>
        <div v-if="state.phase === 'offline'" class="banner bad" data-test="offline">{{ state.error }}</div>
        <div v-if="state.phase === 'loading' && !storage" class="loading"><span class="spinner" /> Asking your server…</div>

        <UiCols>
          <UiSection>
          <UiRow icon="upload" label="Upload photos" :sub="`Send trail-camera photos from ${thisDevice()} to your server`" data-test="upload-row" @click="push('/forecast/upload')" />
          </UiSection>

          <UiSection title="Copying now">
            <template #right>
              <span v-if="state.phase === 'live'" class="live" data-test="live"><span class="dot" /> Live</span>
              <span v-else-if="state.phase === 'polling'" class="live muted">Updates every few seconds</span>
            </template>
            <div v-if="active" class="pad transfer" data-test="active">
              <div class="state">{{ stateText(active) }}</div>
              <div class="muted small">{{ source(active) }}</div>
              <form v-if="asking" class="ask" data-test="card-camera" @submit.prevent="startCopy">
                <select v-model="camera" class="field" aria-label="Camera" data-test="card-camera-pick" :disabled="picking">
                  <option value="" disabled>Pick a camera…</option>
                  <option v-for="c in cams" :key="c.camera" :value="c.camera">{{ labels.get(c.camera) ?? c.name }}</option>
                  <option :value="NEW">A new camera…</option>
                </select>
                <input v-if="camera === NEW" v-model="newCamera" class="ch-input" maxlength="64" autocomplete="off" aria-label="New camera's name" placeholder="North feeder" data-test="card-camera-new" :disabled="picking" />
                <p v-if="cameraError" class="askerr small" role="alert" data-test="card-camera-error">{{ cameraError }}</p>
                <UiButton title="Copy the card" icon="check" :loading="picking" data-test="card-camera-go" @click="startCopy" />
                <p class="muted small">Asked once: next time, this card is copied by itself.</p>
              </form>
              <template v-else>
              <div class="bar" role="progressbar" :aria-valuenow="activeShare === null ? undefined : Math.floor(activeShare * 100)" aria-valuemin="0" aria-valuemax="100">
                <div class="fill" :class="{ unknown: activeShare === null }" :style="{ width: activeShare === null ? '30%' : `${activeShare * 100}%` }" />
              </div>
              <div class="numbers">
                <span>{{ filesText(active) }}</span>
                <span v-if="percent(active)">{{ percent(active) }}</span>
              </div>
              <div v-if="active.bytes_total" class="muted small">{{ fmtBytes(active.bytes_done) }} of {{ fmtBytes(active.bytes_total) }}</div>
              <div v-if="speedText(active)" class="muted small" data-test="speed">{{ speedText(active) }}</div>
              <p v-if="active.source === 'sd'" class="muted small">Leave the card in until it says it's safe to remove.</p>
              </template>
              <UiButton v-if="canCancel(active)" title="Stop copying" kind="secondary" icon="cancel" :loading="canceling" @click="cancel" />
            </div>
            <div v-else-if="state.phase === 'offline'" class="pad muted small" data-test="idle-unknown">
              Can't check copies until the server is back.
            </div>
            <div v-else-if="state.phase !== 'loading' || storage" class="pad muted small" data-test="idle">
              Nothing copying right now. Plug a camera's SD card into the server, or send photos to its SFTP inbox.
            </div>
          </UiSection>

          <UiSection v-if="state.recent.length" title="Recent copies">
            <UiRow
              v-for="i in state.recent"
              :key="i.id"
              :icon="i.state === 'failed' ? 'alert-outline' : i.state === 'done' ? 'check' : 'cancel'"
              :icon-color="i.state === 'failed' ? 'var(--ch-danger)' : undefined"
              :label="stateText(i)"
              :sub="recentSub(i)"
            />
          </UiSection>
          <template #more>
            <template v-if="storage">
              <UiSection title="Drive">
                <template v-if="drive?.present">
                  <UiRow icon="harddisk" :label="drive.label ?? 'External drive'" :value="drive.fs ?? undefined" />
                  <div v-if="used !== null" class="pad">
                    <div class="bar" role="meter" aria-label="Drive space used" :aria-valuenow="Math.round(used * 100)" aria-valuemin="0" aria-valuemax="100">
                      <div class="fill" :class="{ low: drive.low_space }" :style="{ width: `${used * 100}%` }" />
                    </div>
                    <div class="numbers">
                      <span>{{ fmtBytes(drive.free_bytes) }} free</span>
                      <span class="muted">of {{ fmtBytes(drive.total_bytes) }}</span>
                    </div>
                  </div>
                  <div v-if="drive.low_space" class="banner warn inset" data-test="low-space">
                    The drive is almost full. New photos may not fit: free up space on it, or plug in a bigger one.
                  </div>
                </template>
                <UiRow v-else icon="harddisk" label="No drive plugged in" sub="Plug a USB flash drive or hard drive into the server to keep photos on it." />
              </UiSection>

              <UiSection title="SFTP inbox">
            <UiRow icon="folder-network-outline" label="Inbox" :value="sftp?.enabled ? 'On' : 'Off'" :sub="sftp?.enabled ? 'Copy photos to the server from a phone or computer with an SFTP app.' : `A folder on the server you can copy photos into over the network with an SFTP (file transfer) app. Turn it on ${panel}.`" />
                <template v-if="sftp?.enabled">
                  <UiRow v-if="host" label="Address" :value="host" selectable>
                    <template #right><button class="copy" aria-label="Copy the address" @click="copy('Address', host)"><MdiIcon name="content-copy" :size="18" /></button></template>
                  </UiRow>
                  <UiRow label="Port" :value="sftp.port" selectable>
                    <template #right><button class="copy" aria-label="Copy the port" @click="copy('Port', sftp.port)"><MdiIcon name="content-copy" :size="18" /></button></template>
                  </UiRow>
                  <UiRow v-if="sftp.user" label="User" :value="sftp.user" selectable>
                    <template #right><button class="copy" aria-label="Copy the user" @click="copy('User', sftp.user)"><MdiIcon name="content-copy" :size="18" /></button></template>
                  </UiRow>
                  <div v-if="sftp.fingerprint" class="row-fp">
                    <MdiIcon name="key-outline" :size="20" color="var(--ch-sub)" />
                    <div class="body">
                      <div class="label">Server fingerprint</div>
                      <div class="fp" data-test="fingerprint">{{ sftp.fingerprint }}</div>
                    </div>
                    <button class="copy" aria-label="Copy the fingerprint" @click="copy('Fingerprint', sftp.fingerprint)"><MdiIcon name="content-copy" :size="18" /></button>
                  </div>
                  <p class="pad muted small">
                The password is the one set {{ panel }}; it's never shown here. The first time you connect, check
                    that your SFTP app shows this same fingerprint.
                  </p>
                </template>
              </UiSection>

              <UiSection title="SD card import">
                <UiRow v-if="auto" icon="sd" label="Copy cards on their own" :value="auto.value" :sub="auto.sub" />
                <UiRow v-if="storage.hardware.model" icon="chip" label="Server" :value="storage.hardware.model" />
              </UiSection>

          <!-- the server's own pages: where all of this is changed is one tap away -->
          <UiSection v-if="hosted">
            <UiRow icon="cog-outline" label="Change these" sub="Settings › Photos" data-test="storage-settings" @click="push('/settings/photos')" />
          </UiSection>
            </template>
          </template>
        </UiCols>
      </template>

      <p class="muted foot">
        Status from your CheapHunter Forecast server, while this screen is open. Text and numbers only: no photos are shown or sent to the app,
        and nothing here is kept on {{ thisDevice() }}.
      </p>
    </template>
  </AppPage>
</template>

<style scoped>
.banner {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ch-soft);
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.banner.inset {
  margin: 0 14px 12px;
}
.warn {
  background: #fff4d6;
  color: #5b4500;
}
.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
}
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px;
  color: var(--ch-sub);
}
.spinner {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.live {
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ch-brand-ink);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}
.transfer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ask {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.field {
  width: 100%;
  min-height: 48px;
  padding: 0 10px;
  border: 1px solid var(--ch-field, var(--ch-sub));
  border-radius: 10px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 16px;
}
.askerr {
  color: var(--ch-danger-ink);
}
.state {
  font-weight: 600;
  font-size: 16px;
}
.small {
  font-size: 13px;
  margin: 0;
}
.bar {
  height: 10px;
  border-radius: 5px;
  background: var(--ch-line);
  overflow: hidden;
}
.fill {
  height: 100%;
  background: var(--ch-brand);
  border-radius: 5px;
  transition: width 0.4s ease;
}
.fill.low {
  background: var(--ch-danger);
}
.fill.unknown {
  opacity: 0.5;
}
.numbers {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  margin-top: 6px;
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
.row-fp {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.row-fp .body {
  flex: 1;
  min-width: 0;
}
.row-fp .label {
  font-size: 15px;
}
.fp {
  font-family: ui-monospace, monospace;
  font-size: 12px;
  color: var(--ch-sub);
  word-break: break-all;
  user-select: text;
  -webkit-user-select: text;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
