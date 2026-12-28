<script setup lang="ts">
import { Clipboard } from '@capacitor/clipboard';
import { onIonViewDidLeave, onIonViewWillEnter, useBackButton } from '@ionic/vue';
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';
import { routeLocationKey } from 'vue-router';
import CameraPlaces from '../components/CameraPlaces.vue';
import ForecastConnectChoices, { type ConnectWay } from '../components/ForecastConnectChoices.vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import UiSwitch from '../components/ui/UiSwitch.vue';
import { confirmDialog, once, showAlert, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { usePageShowing } from '../composables/pageShowing';
import { confirmInsecure } from '../composables/insecurePrompt';
import {
  dayOnly, DowngradeBlocked, explainError, fitThroughOf, forecastServer, getStatus, isConnectionFailure, isSetupRequired, loadForecast, loadPairing, locationRow, modelsRow, pair, refreshRole, waitingForCameraNote,
  type ForecastResponse, type ServerStatus, PairingCanceled, PairingError, readManualInput, readPairingInput,
  disconnectWords, openServerSettings, recheckConnection, scopeWords, replaceQuestion, SETUP_HTTP_MESSAGE, SETUP_MESSAGE, thisDevice, unpair, usesHttp, withdrawHttp, privilegedWords, type PairingInput, type PairingPayload, type SetupLink,
} from '../lib/forecastServer';
import { HttpError } from '../lib/platform/http';
import { openExternal } from '../lib/platform/share';
import { scanQrWithCamera } from '../lib/qrDecode';
import { cameraLabels } from '../lib/serverUpload';
import { canSeePlaces, isPrivileged } from '../lib/shareAccess';
import { sharedCount } from '../lib/sharedPhotos';
import { dismissRecheckNotice, getRecheck, pauseRecheck, recheckLine, recheckSub, runLine, undoRecheck, type RecheckState } from '../lib/serverRecheck';
import { dismissedUpdate, dismissUpdate, howToUpdateUrl, setUpdateCheck, UPDATE_CHECK_LABEL, UPDATE_CHECK_SUB, updateInfo, visibleUpdateLine } from '../lib/serverUpdates';

const { router } = useNav();
const busy = ref<'scan' | 'pair' | 'check' | 'settings' | null>(null);
const pasted = ref('');
const url = ref('');
const token = ref('');
const paired = computed(() => forecastServer.pairing);

/**
 * The way picked under "How do you want to connect?" (null: the question). The Forecast tab's own choices open this
 * screen at their step (?way=scan|paste|type); "Other ways to connect" and Android back return to the question.
 */
const way = ref<ConnectWay | null>(null);
const route = inject(routeLocationKey, null);
const WAYS: ConnectWay[] = ['scan', 'paste', 'type'];
function wayFromRoute() {
  const q = route?.query?.way;
  if (typeof q === 'string' && (WAYS as string[]).includes(q)) way.value = q as ConnectWay;
}
function pick(w: ConnectWay | null) {
  way.value = w;
}
// Android back on a step: back to the question (above the router's own back); otherwise the usual back
const showing = usePageShowing();
let backReg: { unregister: () => void } | null = null;
onMounted(() => {
  const b = useBackButton(150, (next: () => void) => {
    if (way.value && showing()) way.value = null;
    else next();
  }) as unknown;
  backReg = b && typeof (b as any).unregister === 'function' ? (b as any) : null;
});
onBeforeUnmount(() => backReg?.unregister());

const admin = computed(() => paired.value?.role === 'admin');

/** The server's status (admin only): what it holds, its cameras, and anything that needs a look. */
const status = ref<ServerStatus | null>(null);
/**
 * Why the server can't be used just now, said once at the top instead of a "Connected" that isn't true:
 *   removed: the server answered that this key no longer works (the device was removed, or the key changed);
 *            trying again can't help, pairing again does, so the choices are put right under it;
 *   unreachable: no answer at all (no signal, server off): a tap tries again;
 *   problem: the server answered with an error of its own: a tap tries again.
 */
const trouble = ref<{ kind: 'removed' | 'unreachable' | 'problem'; text: string } | null>(null);
const removed = computed(() => trouble.value?.kind === 'removed');
function troubleOf(e: unknown): NonNullable<typeof trouble.value> {
  if (e instanceof HttpError && e.status === 401) return { kind: 'removed', text: '' };
  return { kind: isConnectionFailure(e) ? 'unreachable' : 'problem', text: explainError(e) };
}
const checking = ref(false);
const statusLabels = computed(() => cameraLabels(status.value?.cameras ?? []));
/** Photos at the top of a storage the server won't read until a camera is picked for them. */
const waitingNote = computed(() => waitingForCameraNote(status.value));
async function loadStatus() {
  if (!paired.value || forecastServer.blocked) {
    status.value = null;
    trouble.value = null;
    return;
  }
  if (!admin.value) {
    // a share key has no status to read: ask the server which key this is, so a server that is off or a key the
    // owner removed is said here too, not a bare "Connected"
    status.value = null;
    try {
      await refreshRole();
      trouble.value = null;
    } catch (e) {
      trouble.value = troubleOf(e);
    }
    return;
  }
  hiddenUpdate.value = await dismissedUpdate();
  try {
    status.value = await getStatus();
    trouble.value = null;
  } catch (e) {
    status.value = null; // offline: the tools below still show
    trouble.value = troubleOf(e);
    return;
  }
  // the forecast itself, for what the status doesn't say (which properties have no location). Best effort: the
  // saved copy when the server can't be asked, nothing when there is none; the rows that need it just aren't shown
  try {
    forecast.value = (await loadForecast()).forecast;
  } catch {
    forecast.value = null;
  }
}
/** The whole-server forecast, when it could be read (see loadStatus). */
const forecast = ref<ForecastResponse | null>(null);
const noLocation = computed(() => locationRow(status.value, forecast.value));
const noModels = computed(() => modelsRow(status.value));
/** "Forecast checked through": the day, when the server says one (newer servers, photos waiting); else no row. */
const checkedThrough = computed(() => {
  const t = fitThroughOf(forecast.value?.fit_through);
  return t ? dayOnly(t) : null;
});

async function retryStatus() {
  checking.value = true;
  try {
    await loadStatus();
  } finally {
    checking.value = false;
  }
}

onMounted(async () => {
  wayFromRoute();
  if (!forecastServer.loaded) await loadPairing();
});
// each time the screen shows (first time, and back from Upload, Storage or Server settings)
onIonViewWillEnter(async () => {
  if (!forecastServer.loaded) await loadPairing();
  onScreen = true;
  await Promise.all([loadStatus(), loadRecheck()]);
});

/**
 * "Checking photos again" (serverRecheck.ts): the server's background re-check after a better animal model, with
 * Pause and Resume, its notice and an Undo of the last check. Refreshed every 15 s while one runs and this screen
 * shows; never with a share key.
 */
const recheck = ref<RecheckState | null>(null);
const recheckBusy = ref(false);
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let onScreen = false;
function stopRecheckPoll() {
  if (recheckTimer) clearTimeout(recheckTimer);
  recheckTimer = null;
}
async function loadRecheck() {
  stopRecheckPoll();
  if (!admin.value || forecastServer.blocked) {
    recheck.value = null;
    return;
  }
  try {
    recheck.value = await getRecheck();
  } catch {
    // offline: keep what was shown
  }
  if (onScreen && recheck.value?.job && !recheck.value.job.paused) recheckTimer = setTimeout(() => void loadRecheck(), 15000);
}
const recheckShown = computed(() => !!recheck.value && !!(recheck.value.job || recheck.value.notice || recheck.value.lastRun));
const recheckPct = computed(() => {
  const j = recheck.value?.job;
  return j && j.total ? Math.floor((100 * j.done) / j.total) : 0;
});
async function toggleRecheck() {
  const j = recheck.value?.job;
  if (!j || recheckBusy.value) return;
  recheckBusy.value = true;
  try {
    recheck.value = await pauseRecheck(!j.paused);
    await toast(recheck.value.job?.paused ? 'Paused' : 'Checking again');
  } catch (e) {
    await showAlert("Couldn't change it", explainError(e));
  } finally {
    recheckBusy.value = false;
    void loadRecheck();
  }
}
async function closeRecheckNotice() {
  try {
    recheck.value = await dismissRecheckNotice();
  } catch (e) {
    await showAlert("Couldn't close the note", explainError(e));
  }
}
async function undoLastRecheck() {
  const r = recheck.value?.lastRun;
  if (!r || recheckBusy.value) return;
  if (!(await confirmDialog('Undo the last check?', `${runLine(r)}. Undo puts back the labels it replaced. Your own fixes stay as they are.`, 'Undo'))) return;
  recheckBusy.value = true;
  try {
    const { photos, state } = await undoRecheck(r.job);
    recheck.value = state;
    await toast(photos === 1 ? '1 photo put back' : `${photos.toLocaleString()} photos put back`);
  } catch (e) {
    await showAlert("Couldn't undo it", explainError(e));
  } finally {
    recheckBusy.value = false;
  }
}
onIonViewDidLeave(() => {
  onScreen = false;
  stopRecheckPoll();
});
onBeforeUnmount(() => {
  onScreen = false;
  stopRecheckPoll();
});

/** Check for new versions (the server's own setting, off by default; serverUpdates.ts): read from the status. */
const update = computed(() => updateInfo(status.value));
/** The version hidden with the notice's ✕ (saved on the phone): it stays hidden until a newer one is out. */
const hiddenUpdate = ref<string | null>(null);
const updateNotice = computed(() => visibleUpdateLine(update.value, hiddenUpdate.value));
async function hideUpdateNotice() {
  const v = update.value.latest;
  if (!v) return;
  hiddenUpdate.value = v;
  await dismissUpdate(v);
}
const savingUpdate = ref(false);
async function toggleUpdateCheck(on: boolean) {
  if (savingUpdate.value) return;
  savingUpdate.value = true;
  try {
    const u = await setUpdateCheck(on);
    if (status.value) status.value = { ...status.value, update_check: u.enabled, update_available: u.available, latest_version: u.latest, checked_at: u.checkedAt };
    await toast(on ? 'Check for new versions: on' : 'Check for new versions: off');
  } catch (e) {
    await showAlert("Couldn't change the setting", explainError(e));
  } finally {
    savingUpdate.value = false;
  }
}
/** The steps for updating: the server's own How-to page, in the browser (no key needed, works without internet). */
async function openUpdateHowTo() {
  if (paired.value) await openExternal(howToUpdateUrl(paired.value.url));
}

/** The same settings in the phone's browser (downloads such as backups work there). No confirm: nothing changes. */
async function openPanel() {
  if (paired.value) await openExternal(`${paired.value.url}/`);
}

async function connect(payload: PairingPayload) {
  if (paired.value) {
    const q = replaceQuestion(paired.value, payload);
    if (!(await confirmDialog(q.header, q.message, q.ok))) return;
  }
  busy.value = 'pair';
  // photos shared from another app were waiting for a server (asked now: the Upload screen underneath takes them as it connects)
  const photosWaiting = sharedCount() > 0;
  try {
    const { pairing, warnings } = await pair(payload, { confirmInsecure });
    pasted.value = url.value = token.value = '';
    way.value = null;
    trouble.value = null;
    await toast(payload.code ? 'Connected: this device has its own key' : pairing.role === 'admin' ? 'Connected with the admin access key' : 'Connected with a read-only share key');
    if (warnings.length) await showAlert('Connected', warnings.join('\n\n'));
    if (pairing.role !== 'admin' || !photosWaiting) router.navigate('/forecast', 'back', 'replace');
    else if (window.history.state?.back === '/forecast/upload') router.back(); // that screen is right under this one
    else router.navigate('/forecast/upload', 'back', 'replace');
  } catch (e) {
    if (e instanceof PairingCanceled) await toast('Not connected');
    else await showAlert(isSetupRequired(e) ? "This server isn't set up yet" : "Couldn't connect", explainError(e));
  } finally {
    busy.value = null;
  }
}

function read(f: () => PairingInput) {
  try {
    return f();
  } catch (e) {
    void showAlert("Couldn't read that", e instanceof PairingError ? e.message : String(e));
    return null;
  }
}

/**
 * A first-run setup link: explain, then open it in the browser (https only). Nothing is fetched from it and no key
 * goes to it: the browser finishes setup, and the pairing code the server shows at the end is scanned here.
 */
async function openSetup(link: SetupLink) {
  if (link.http) {
    await showAlert('Setup link not opened', `${SETUP_MESSAGE}\n\n${SETUP_HTTP_MESSAGE}`);
    return;
  }
  if (await confirmDialog("This server isn't set up yet", `${SETUP_MESSAGE}\n\nOpen the setup page on ${link.host} in your browser?`, 'Open setup'))
    await openExternal(link.url);
}

async function use(input: PairingInput | null) {
  if (!input) return;
  if (input.kind === 'setup') await openSetup(input.link);
  else await connect(input.payload);
}

async function scan(from: 'camera' | 'gallery') {
  busy.value = 'scan';
  let text: string | null = null;
  try {
    text = await scanQrWithCamera(from);
  } catch (e: any) {
    await showAlert('Scan', String(e?.message ?? e));
  } finally {
    busy.value = null;
  }
  if (!text) return;
  await use(read(() => readPairingInput(text!)));
}

async function pasteFromClipboard() {
  try {
    const { value } = await Clipboard.read();
    pasted.value = String(value ?? '');
  } catch {
    await toast('Long-press the box and choose Paste');
  }
}

async function usePasted() {
  await use(read(() => readPairingInput(pasted.value)));
}

async function useManual() {
  await use(read(() => readManualInput(url.value, token.value)));
}

async function check() {
  busy.value = 'check';
  try {
    const p = await recheckConnection({ confirmInsecure });
    await toast(p.role === 'admin' ? 'Connection and admin access key: OK' : 'Connection and read-only share key: OK');
    void loadStatus();
  } catch (e) {
    if (e instanceof DowngradeBlocked) await showAlert('Something is wrong with the connection', e.message);
    else if (e instanceof PairingCanceled) await toast('Nothing changed');
    else await showAlert('The test failed', explainError(e));
  } finally {
    busy.value = null;
  }
}

/** The server's own web Settings, inside the app, signed in with a one-time code (never the key). Admin only. */
async function settings(section = '') {
  busy.value = 'settings';
  try {
    await openServerSettings(section);
    void loadStatus(); // back from Server settings: e.g. photos waiting for a camera have one now
  } catch (e) {
    if (e instanceof DowngradeBlocked) await showAlert('Something is wrong with the connection', e.message);
    else await showAlert("Couldn't open the server's settings", explainError(e));
  } finally {
    busy.value = null;
  }
}

// once(): a second tap while the box is up or the disconnect is still running does nothing
const forget = once(async () => {
  if (!(await confirmDialog('Disconnect from this server?', disconnectWords(paired.value), 'Disconnect', true))) return;
  await unpair();
  await toast('Disconnected');
});


const stopHttp = once(async () => {
  if (
    !(await confirmDialog(
      `${httpOffLabel.value}?`,
      "Cheap Hunter forgets that you allowed the unencrypted link (http) and uses the server's secure link (https) if it has one now. If it doesn't, Cheap Hunter disconnects from it: set up https on the server, then connect again.",
      httpOffLabel.value,
      true,
    ))
  )
    return;
  const r = await withdrawHttp();
  await toast(r === 'https' ? 'Now using the secure link (https)' : 'Disconnected: the server has no secure link (https)');
});

/**
 * The Connection row in everyday words. The http risk stays said plainly (the https-first policy): safe only on a
 * home network, and never over the internet; the app moves to https on its own when the server offers it.
 */
const connection = computed(() => {
  const p = paired.value;
  if (!p) return null;
  if (!usesHttp(p)) return { icon: 'shield-check-outline', value: 'Secure', sub: 'Encrypted (https): safe at home and over the internet.' };
  const when = p.insecure ? ` You allowed it on ${new Date(p.insecure.agreedAt).toLocaleDateString()}.` : '';
  if (p.insecure?.level === 'home')
    return {
      icon: 'home-outline',
      value: 'Home network only',
      sub: `Safe on your home Wi-Fi. Not safe over the internet: the app switches to a secure link (https) on its own when the server offers one.${when}`,
    };
  if (p.insecure)
    return {
      icon: 'shield-alert-outline',
      value: 'Not secure',
      sub: `Not encrypted (http): anyone on the network between you and the server can copy your key. Set up https on the server; the app switches to it on its own.${when}`,
    };
  return { icon: 'shield-alert-outline', value: 'Not secure', sub: 'Not encrypted (http). Test the connection to continue.' };
});
/** The row (and dialog) that withdraws the http agreement. */
const httpOffLabel = computed(() => (paired.value?.insecure?.level === 'home' ? 'Turn off home-network mode' : 'Stop using the unencrypted link'));

const scopes = computed(() =>
  isPrivileged(paired.value) ? privilegedWords(paired.value?.scopes ?? []) : scopeWords(paired.value?.scopes?.length ? paired.value.scopes : ['forecast']),
);
const cameras = computed(() => {
  const p = paired.value;
  if (!p) return '';
  const parts = [];
  if (p.properties) parts.push(`${p.properties.length} propert${p.properties.length === 1 ? 'y' : 'ies'}`);
  if (p.cameras) parts.push(`${p.cameras.length} camera${p.cameras.length === 1 ? '' : 's'}`);
  return parts.length ? `limited to ${parts.join(' and ')}` : 'all cameras';
});
</script>

<template>
  <AppPage title="Forecast server">
    <div v-if="forecastServer.notice && !paired" class="notice">{{ forecastServer.notice }}</div>
    <div v-if="forecastServer.blocked && paired" class="notice bad">{{ forecastServer.blocked }}</div>
    <!-- a way picked: only its one short step, with an obvious way back to the question -->
    <template v-if="way">
      <button type="button" class="back-link" data-test="other-ways" @click="pick(null)">
        <MdiIcon name="chevron-left" :size="22" /> Other ways to connect
      </button>
      <UiSection v-if="way === 'scan'" :title="paired ? 'Connect to another server' : ''" data-test="step-scan">
        <h2 class="step-h">Scan the code</h2>
        <p class="t">Your own server: open its web page and tap <b>Connect your phone</b>. A hunting buddy: ask them to show you the code for your key.</p>
        <div class="pad actions">
          <UiButton title="Scan with the camera" icon="qrcode-scan" :loading="busy === 'scan'" :disabled="!!busy" @click="scan('camera')" />
          <UiButton title="Use a photo of the code" kind="secondary" icon="image-outline" :disabled="!!busy" @click="scan('gallery')" />
        </div>
      </UiSection>
      <UiSection v-else-if="way === 'paste'" :title="paired ? 'Connect to another server' : ''" data-test="step-paste">
        <h2 class="step-h">Someone sent me a key</h2>
        <p class="t">Paste the whole message they sent you, words and all.</p>
        <div class="pad actions">
          <textarea v-model="pasted" class="ch-input mono" rows="5" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Paste the whole message here" aria-label="The message with the key" />
          <div class="row2">
            <UiButton title="Paste" kind="secondary" icon="clipboard-text-outline" :disabled="!!busy" @click="pasteFromClipboard" />
            <UiButton title="Connect" icon="check" :loading="busy === 'pair'" :disabled="!!busy || !pasted.trim()" @click="usePasted" />
          </div>
        </div>
      </UiSection>
      <UiSection v-else :title="paired ? 'Connect to another server' : ''" data-test="step-type">
        <h2 class="step-h">Type the address</h2>
        <p class="t">On your server's web page, tap <b>Connect your phone</b>, then <b>Type the address instead</b>: it shows both. Adding a tablet or another phone? Type the pairing code from <b>Add another device</b> instead of the key.</p>
        <div class="pad actions">
          <input v-model="url" class="ch-input" type="url" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="https://forecast.example.com" aria-label="Server address" />
          <input v-model="token" class="ch-input mono" type="password" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Access key or pairing code" aria-label="Access key or pairing code" />
          <UiButton title="Connect" icon="check" :loading="busy === 'pair'" :disabled="!!busy || !url.trim() || !token.trim()" @click="useManual" />
        </div>
      </UiSection>
    </template>

    <template v-else>
    <!-- one state at a time: Connected, or Not connected with the one reason and what to do about it. While the
         server can't be reached the heading doesn't claim either: "Connected" over "Can't reach your server" disagreed -->
    <UiSection v-if="paired" :title="removed ? 'Not connected' : trouble?.kind === 'unreachable' ? 'Your server' : 'Connected'" data-test="connected-section">
      <UiRow
        v-if="removed"
        icon="link-variant-off"
        icon-color="var(--ch-danger, #c62828)"
        :label="admin ? 'This device was removed from your server' : 'This key no longer works'"
        :sub="admin
          ? `Its key was removed or changed on the server, so ${thisDevice()} can no longer see the forecast. Pair again below.`
          : 'The server’s owner removed or changed it. Ask them for a new key, then connect with it below.'"
        data-test="server-removed"
      />
      <UiRow
        v-else-if="trouble"
        :icon="trouble.kind === 'unreachable' ? 'wifi-off' : 'alert-outline'"
        icon-color="var(--ch-danger, #c62828)"
        :label="checking ? 'Checking…' : trouble.kind === 'unreachable' ? 'Can\'t reach your server right now' : 'Your server answered with a problem'"
        :sub="`${trouble.text} Tap to try again.`"
        data-test="server-unreachable"
        @click="checking || retryStatus()"
      >
        <!-- a try-again mark, not the › of a row that opens something -->
        <template #right><MdiIcon name="refresh" :size="20" color="var(--ch-sub)" /></template>
      </UiRow>
      <UiRow icon="server-network" label="Server" :value="paired.url" selectable />
      <UiRow
        v-if="!removed"
        icon="shield-account-outline"
        label="Key"
        :value="paired.role === 'admin' ? 'Admin' : (isPrivileged(paired) ? 'Privileged, read-only' : 'Read-only share')"
        :sub="paired.role === 'share' ? `${paired.label ? paired.label + ' · ' : ''}${scopes} · ${cameras}` : 'Full access to this server'"
      />
      <!-- the http warning lives here, with the connection it's about (not on the forecast) -->
      <!-- the state in the label (not squeezed into a right-hand value beside the long note) -->
      <UiRow v-if="connection && !removed" :icon="connection.icon" :label="`Connection: ${connection.value}`" :sub="connection.sub" data-test="connection-row" />
    </UiSection>

    <CameraPlaces v-if="paired && !removed && canSeePlaces(paired)" :key="paired.token" />

    <!-- removed: the way back in comes next, before anything that can't work without the key -->
    <UiSection v-if="paired && removed" title="Pair again" data-test="pair-again">
      <ForecastConnectChoices :question="admin ? 'How do you want to pair again?' : 'How do you want to connect again?'" @pick="pick" />
    </UiSection>

    <UiSection v-if="admin && !removed" title="Server tools" data-test="server-tools">
      <UiRow icon="share-variant" label="Share with someone" sub="Make a read-only key for a hunting buddy" @click="router.push('/forecast/share')" />
      <UiRow icon="upload" label="Upload photos" :sub="`Send trail-camera photos from ${thisDevice()} to your server`" data-test="upload-row" @click="router.push('/forecast/upload')" />
      <UiRow icon="harddisk" label="Photos & storage" sub="Drive space, SFTP inbox and SD card copies" @click="router.push('/forecast/storage')" />
      <UiRow
        icon="cog-outline"
        :label="busy === 'settings' ? 'Opening…' : 'Server settings'"
        sub="Cameras, share keys and all settings, here in the app, signed in for you"
        data-test="server-settings"
        @click="busy || settings()"
      />
      <UiRow icon="open-in-new" label="Server settings in a browser" sub="The same page in your browser, for downloads such as backups. Sign in there with the admin key." data-test="web-panel" @click="openPanel" />
      <UiRow v-if="update.enabled !== null" icon="update" :label="UPDATE_CHECK_LABEL" :sub="UPDATE_CHECK_SUB" data-test="update-check-row">
        <template #right><UiSwitch :model-value="update.enabled === true" :label="UPDATE_CHECK_LABEL" data-test="update-check-switch" @update:model-value="toggleUpdateCheck" /></template>
      </UiRow>
    </UiSection>

    <UiSection v-if="admin && recheckShown && recheck" title="Animal model" data-test="recheck">
      <div v-if="recheck.notice" class="update-notice">
        <UiRow
          class="update-notice-row"
          icon="paw"
          icon-color="var(--ch-brand-ink)"
          :label="`Now using ${recheck.notice.name}, a better animal model`"
          sub="Photos it was unsure about are being checked again, in the background. Your own fixes stay."
          data-test="recheck-notice"
        />
        <button type="button" class="update-x" aria-label="OK, got it" data-test="recheck-notice-hide" @click="closeRecheckNotice">
          <MdiIcon name="close" :size="20" color="var(--ch-sub)" />
        </button>
      </div>
      <div v-if="recheck.job" class="pad recheck-job" data-test="recheck-job">
        <div class="recheck-line">{{ recheckLine(recheck.job) }}</div>
        <div class="bar" role="progressbar" aria-label="Checking photos again" :aria-valuenow="recheckPct" aria-valuemin="0" aria-valuemax="100">
          <div class="fill" :class="{ paused: recheck.job.paused }" :style="{ width: `${recheckPct}%` }" />
        </div>
        <div class="muted small">{{ recheckSub(recheck.job) }}</div>
        <UiButton
          :title="recheck.job.paused ? 'Resume' : 'Pause'"
          kind="secondary"
          :icon="recheck.job.paused ? 'play' : 'pause'"
          :loading="recheckBusy"
          data-test="recheck-pause"
          @click="toggleRecheck"
        />
      </div>
      <UiRow
        v-if="recheck.lastRun && !recheck.job"
        icon="undo"
        :label="runLine(recheck.lastRun)"
        sub="Tap to undo it. See each photo, old against new, in the web control panel → Models."
        data-test="recheck-undo"
        @click="undoLastRecheck"
      />
    </UiSection>

    <UiSection v-if="admin && status" title="Status" data-test="server-status">
      <div v-if="updateNotice" class="update-notice">
        <UiRow
          class="update-notice-row"
          icon="update"
          icon-color="var(--ch-brand-ink)"
          :label="updateNotice"
          sub="Tap for the steps to update your server"
          data-test="update-notice"
          @click="openUpdateHowTo"
        />
        <button type="button" class="update-x" aria-label="Hide until the next version" data-test="update-notice-hide" @click="hideUpdateNotice">
          <MdiIcon name="close" :size="20" color="var(--ch-sub)" />
        </button>
      </div>
      <UiRow v-if="noLocation" icon="alert-outline" :label="noLocation.label" :sub="noLocation.sub" data-test="no-location" @click="busy || settings('location')" />
      <UiRow v-if="noModels" icon="alert-outline" :label="noModels.label" :sub="noModels.sub" data-test="no-models" @click="busy || settings('advanced')" />
      <UiRow
        v-if="waitingNote"
        icon="alert-outline"
        :label="waitingNote"
        sub="Pick one in Server settings → Folders & cameras."
        data-test="waiting-for-camera"
        @click="busy || settings()"
      />
      <UiRow label="Photos up to" :value="dayOnly(status.data_as_of)" />
      <!-- only when a camera's newer photos aren't in yet: the day the forecast learns from and is checked through -->
      <UiRow v-if="checkedThrough" label="Forecast checked through" :value="checkedThrough" data-test="fit-through" />
      <UiRow label="Forecast built" :value="dayOnly(status.forecast_built_at)" />
      <UiRow v-if="status.queue" label="Photo queue" :value="`${status.queue.pending ?? 0} waiting${status.queue.errors ? ` · ${status.queue.errors} failed` : ''}`" />
      <UiRow
        v-for="c in status.cameras ?? []"
        :key="c.camera"
        icon="cctv"
        :label="statusLabels.get(c.camera) ?? (c.name || c.camera)"
        :value="`${(c.photos ?? 0).toLocaleString()} ${c.photos === 1 ? 'photo' : 'photos'}`"
        :sub="c.last_photo ? `Last photo: ${dayOnly(c.last_photo)}` : undefined"
      />
    </UiSection>

    <UiSection v-if="paired" title="Test or disconnect">
      <UiRow v-if="!removed" icon="refresh" :label="busy === 'check' ? 'Testing…' : 'Test the connection'" sub="Checks the address and the key" @click="busy || check()" />
      <UiRow
        v-if="usesHttp(paired)"
        icon="link-variant-off"
        :label="httpOffLabel"
        sub="Use the server's secure link (https) if it has one; if not, disconnect"
        data-test="http-off"
        @click="stopHttp"
      />
      <UiRow icon="link-variant-off" label="Disconnect from this server" data-test="disconnect" @click="forget" />
    </UiSection>

    <UiSection v-if="paired && !removed" title="Connect to another server">
      <ForecastConnectChoices @pick="pick" />
    </UiSection>
    <ForecastConnectChoices v-else-if="!paired" class="first-choices" @pick="pick" />
    </template>

    <div class="muted note" data-test="pair-privacy">
      <ul>
        <li>The app talks only to the server you connect.</li>
        <li>Photos are never saved on {{ thisDevice() }}.</li>
        <li>The key stays on {{ thisDevice() }} and isn't in backups.</li>
      </ul>
      <details>
        <summary>More about privacy</summary>
        <p>
          Cheap Hunter reads the server's forecast and, when you open it, the season log, with photos only for the admin access
          key or a share key its owner allowed photos. With the admin access key you can also tell the forecast you were at a camera (I was at a camera), make, change or revoke share keys, send it
          photos you pick with Upload photos, see the server's photo drive and copies in progress, or open its own Settings page, which can show
          your photos.
        </p>
        <p>
          The app always tries https:// first. If the server only answers over plain http://, it asks you before using it, with a strong warning
          for anything outside your home network.
        </p>
      </details>
    </div>
  </AppPage>
</template>

<style scoped>
.recheck-job {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
  padding-bottom: 12px;
}
.recheck-line {
  font-weight: 600;
}
.recheck-job .bar {
  height: 10px;
  border-radius: 5px;
  background: var(--ch-line);
  overflow: hidden;
}
.recheck-job .fill {
  height: 100%;
  background: var(--ch-brand);
  border-radius: 5px;
  transition: width 0.4s ease;
}
.recheck-job .fill.paused {
  opacity: 0.5;
}
.recheck-job .small {
  font-size: 13px;
  margin: 0;
}
.update-notice {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--ch-line);
}
.update-notice .update-notice-row {
  flex: 1;
  min-width: 0;
  border-bottom: 0;
  padding-right: 4px;
}
.update-x {
  flex: none;
  width: 44px;
  height: 44px;
  margin-right: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: none;
}
.update-x:active {
  background: var(--ch-soft);
}
.notice {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 14px;
}
.notice.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
}
.back-link {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 44px;
  margin: 8px 8px 0;
  padding: 0 8px 0 2px;
  border: 0;
  background: none;
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  color: var(--ch-brand-ink);
}
.step-h {
  margin: 0;
  padding: 12px 14px 0;
  font-size: 19px;
  font-weight: 700;
}
.first-choices {
  padding: 8px 16px 0;
}
.t {
  margin: 0;
  padding: 10px 14px 0;
  font-size: 14px;
  line-height: 1.43;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.row2 {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.row2 > * {
  flex: 1 1 0;
}
.mono {
  font-family: ui-monospace, monospace;
  font-size: 13px;
}
textarea.ch-input {
  resize: vertical;
}
.note {
  margin: 16px;
  font-size: 13px;
  line-height: 1.4;
}
.note ul {
  margin: 0 0 8px;
  padding-left: 18px;
}
.note summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  font-weight: 600;
  color: var(--ch-brand-ink);
}
.note p {
  margin: 6px 0;
}
</style>
