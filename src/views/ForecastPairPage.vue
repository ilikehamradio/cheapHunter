<script setup lang="ts">
import { Clipboard } from '@capacitor/clipboard';
import { computed, onMounted, ref } from 'vue';
import ForecastSetupGuideLink from '../components/ForecastSetupGuideLink.vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { confirmInsecure } from '../composables/insecurePrompt';
import {
  DowngradeBlocked, explainError, forecastServer, isSetupRequired, loadPairing, pair, PairingCanceled, PairingError, readManualInput, readPairingInput,
  openServerSettings, recheckConnection, replaceQuestion, SETUP_HTTP_MESSAGE, SETUP_MESSAGE, unpair, usesHttp, withdrawHttp, type PairingInput, type PairingPayload, type SetupLink,
} from '../lib/forecastServer';
import { openExternal } from '../lib/platform/share';
import { scanQrWithCamera } from '../lib/qrDecode';

const { router } = useNav();
const busy = ref<'scan' | 'pair' | 'check' | 'settings' | null>(null);
const pasted = ref('');
const url = ref('');
const token = ref('');
const showManual = ref(false);
const paired = computed(() => forecastServer.pairing);

onMounted(() => {
  if (!forecastServer.loaded) void loadPairing();
});

async function connect(payload: PairingPayload) {
  if (paired.value) {
    const q = replaceQuestion(paired.value, payload);
    if (!(await confirmDialog(q.header, q.message, q.ok))) return;
  }
  busy.value = 'pair';
  try {
    const { pairing, warnings } = await pair(payload, { confirmInsecure });
    pasted.value = url.value = token.value = '';
    await toast(pairing.role === 'admin' ? 'Paired as admin' : 'Paired with a read-only share key');
    if (warnings.length) await showAlert('Paired', warnings.join('\n\n'));
    router.navigate('/forecast', 'back', 'replace');
  } catch (e) {
    if (e instanceof PairingCanceled) await toast('Not paired');
    else await showAlert(isSetupRequired(e) ? "This server isn't set up yet" : "Couldn't pair", explainError(e));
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
    await toast(p.role === 'admin' ? 'Admin access key: OK' : 'Read-only share key: OK');
  } catch (e) {
    if (e instanceof DowngradeBlocked) await showAlert('Something is wrong with the connection', e.message);
    else if (e instanceof PairingCanceled) await toast('Nothing changed');
    else await showAlert('Check failed', explainError(e));
  } finally {
    busy.value = null;
  }
}

/** The server's own web Settings, inside the app, signed in with a one-time code (never the key). Admin only. */
async function settings() {
  busy.value = 'settings';
  try {
    await openServerSettings();
  } catch (e) {
    if (e instanceof DowngradeBlocked) await showAlert('Something is wrong with the connection', e.message);
    else await showAlert("Couldn't open the server's settings", explainError(e));
  } finally {
    busy.value = null;
  }
}

async function forget() {
  if (!(await confirmDialog('Unpair this server?', 'Cheap Hunter forgets the address, the key and the saved forecast. The server itself is not changed.', 'Unpair', true)))
    return;
  await unpair();
  await toast('Unpaired');
}


async function stopHttp() {
  if (
    !(await confirmDialog(
      'Stop using http?',
      "Cheap Hunter forgets your agreement and uses https if the server has it now. If it doesn't, the server is unpaired: set up https on it, then pair again.",
      'Stop using http',
      true,
    ))
  )
    return;
  const r = await withdrawHttp();
  await toast(r === 'https' ? 'Now using https' : 'Unpaired: the server has no https');
}

const connection = computed(() => {
  const p = paired.value;
  if (!p) return null;
  if (!usesHttp(p)) return { value: 'Encrypted (https)', sub: undefined };
  const when = p.insecure ? new Date(p.insecure.agreedAt).toLocaleDateString() : null;
  return {
    value: 'Not encrypted (http)',
    sub: p.insecure ? `You agreed on ${when}${p.insecure.level === 'home' ? ' (home network)' : ''}. The app switches to https on its own when the server has it.` : 'Re-check the connection to continue.',
  };
});

const scopes = computed(() => paired.value?.scopes?.join(', ') || 'forecast');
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
    <UiSection v-if="paired" title="Paired">
      <UiRow icon="server-network" label="Server" :value="paired.url" selectable />
      <UiRow
        icon="shield-account-outline"
        label="Key"
        :value="paired.role === 'admin' ? 'Admin' : 'Read-only share'"
        :sub="paired.role === 'share' ? `${paired.label ? paired.label + ' · ' : ''}${scopes} · ${cameras}` : 'Full access to this server'"
      />
      <UiRow v-if="connection" icon="shield-account-outline" label="Connection" :value="connection.value" :sub="connection.sub" />
      <UiRow
        v-if="paired.role === 'admin'"
        icon="share-variant"
        label="Share with someone"
        sub="Make a read-only key for a hunting buddy"
        @click="router.push('/forecast/share')"
      />
      <UiRow
        v-if="paired.role === 'admin'"
        icon="upload"
        label="Upload photos"
        sub="Send trail-camera photos from this phone to your server"
        @click="router.push('/forecast/upload')"
      />
      <UiRow
        v-if="paired.role === 'admin'"
        icon="harddisk"
        label="Photos & storage"
        sub="Drive space, SFTP inbox and SD card copies"
        @click="router.push('/forecast/storage')"
      />
      <UiRow
        v-if="paired.role === 'admin'"
        icon="cog-outline"
        :label="busy === 'settings' ? 'Opening…' : 'Server settings'"
        sub="The server's own settings page, signed in as admin"
        data-test="server-settings"
        @click="busy || settings()"
      />
      <UiRow icon="refresh" :label="busy === 'check' ? 'Checking…' : 'Re-check connection and key'" @click="busy || check()" />
      <UiRow v-if="usesHttp(paired)" icon="link-variant-off" label="Stop using http" sub="Use https if the server has it, else unpair" @click="stopHttp" />
      <UiRow icon="link-variant-off" label="Unpair" @click="forget" />
    </UiSection>

    <UiSection :title="paired ? 'Pair with another server' : 'Pair with your server'">
      <p class="t">
        <b>Someone sent you a share key?</b> Scan their QR code below, or paste the whole message they sent you into the box under
        "Or paste the key someone sent you".
      </p>
      <p class="t">
        <b>Your own server?</b> CheapHunter Forecast is a server you run yourself for your trail cameras. In its web control panel, open
        Settings, "Pair CheapHunter (admin)", and scan the QR code shown there. A new server first shows a setup link: scan or paste it here and Cheap
        Hunter opens it in your browser.
      </p>
      <ForecastSetupGuideLink class="t" />
      <div class="pad actions">
        <UiButton title="Scan QR code" icon="qrcode-scan" :loading="busy === 'scan'" :disabled="!!busy" @click="scan('camera')" />
        <UiButton title="Read QR code from a photo" kind="secondary" icon="image-outline" :disabled="!!busy" @click="scan('gallery')" />
      </div>
    </UiSection>

    <UiSection title="Or paste the key someone sent you">
      <div class="pad actions">
        <textarea v-model="pasted" class="ch-input mono" rows="4" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Paste the whole message or pairing text here" aria-label="Pairing text" />
        <div class="row2">
          <UiButton title="Paste" kind="secondary" icon="clipboard-text-outline" :disabled="!!busy" @click="pasteFromClipboard" />
          <UiButton title="Pair" icon="check" :loading="busy === 'pair' && !!pasted" :disabled="!!busy || !pasted.trim()" @click="usePasted" />
        </div>
      </div>
    </UiSection>

    <UiSection title="Or type the address and key">
      <UiRow v-if="!showManual" icon="keyboard-outline" label="Enter by hand" @click="showManual = true" />
      <div v-else class="pad actions">
        <input v-model="url" class="ch-input" type="url" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="https://forecast.example.com" aria-label="Server address" />
        <input v-model="token" class="ch-input mono" type="password" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Access key" aria-label="Access key" />
        <UiButton title="Pair" icon="check" :loading="busy === 'pair' && !pasted" :disabled="!!busy || !url.trim() || !token.trim()" @click="useManual" />
      </div>
    </UiSection>

    <div class="muted note" data-test="pair-privacy">
      <ul>
        <li>The app talks only to the server you pair.</li>
        <li>Photos are never saved on the phone.</li>
        <li>The key stays on this phone and isn't in backups.</li>
      </ul>
      <details>
        <summary>More about privacy</summary>
        <p>
          Cheap Hunter reads the server's forecast and, when you open them, recent activity and the season log, with photos only for the admin access
          key or a share key its owner allowed photos. With the admin access key you can also log a visit, make, change or revoke share keys, send it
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
  color: var(--ch-danger);
}
.t {
  margin: 0;
  padding: 10px 14px 0;
  font-size: 14px;
  line-height: 20px;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.row2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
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
