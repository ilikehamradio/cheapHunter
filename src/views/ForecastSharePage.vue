<script setup lang="ts">
/**
 * Share with someone (admin key only): make a read-only share key for another person, show it once (QR code,
 * Copy, the phone's Share sheet), and list, edit and revoke keys. The key itself is never saved on this phone and
 * can't be shown again: the server keeps only a hash of it. Nothing is sent to anyone automatically.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import ShareKeyForm, { type ShareForm } from '../components/ShareKeyForm.vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert, toast } from '../composables/dialogs';
import {
  createShareKey, dayOnly, describeShareKey, explainError, forecastServer, getProperties, listShareKeys, loadPairing, PairingError, qrImageSrc, revokeShareKey,
  shareMessage, sharePairing, updateShareKey, type NewShareKey, type ServerProperty, type ShareKey, type ShareKeyDraft, type ShareScope,
} from '../lib/forecastServer';
import { copyText, shareText } from '../lib/platform/share';

const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');

const blank = (): ShareForm => ({ label: '', forecast: true, activity: false, all: true, properties: [], cameras: [] });
const form = ref<ShareForm>(blank());
const keys = ref<ShareKey[] | null>(null);
const notice = ref<string | undefined>();
const properties = ref<ServerProperty[] | null>(null);
const loadError = ref<string | null>(null);
const busy = ref<'make' | 'save' | 'revoke' | null>(null);
/** The key just made: on screen until Done or leaving this screen, never saved. */
const created = ref<NewShareKey | null>(null);
const editing = ref<number | null>(null);
const editForm = ref<ShareForm>(blank());

const toDraft = (f: ShareForm): ShareKeyDraft => ({
  label: f.label,
  scopes: [f.forecast ? 'forecast' : '', f.activity ? 'activity' : ''].filter(Boolean) as ShareScope[],
  properties: f.all ? null : f.properties,
  cameras: f.all ? null : f.cameras,
});
const fromKey = (k: ShareKey): ShareForm => ({
  label: k.label,
  forecast: k.scopes.includes('forecast'),
  activity: k.scopes.includes('activity'),
  all: k.properties === null && k.cameras === null,
  properties: k.properties ?? [],
  cameras: k.cameras ?? [],
});

async function load() {
  loadError.value = null;
  try {
    const [list, props] = await Promise.all([listShareKeys(), getProperties().catch(() => null)]);
    keys.value = list.keys;
    notice.value = list.activity_notice;
    properties.value = props;
  } catch (e) {
    loadError.value = explainError(e);
  }
}

onMounted(async () => {
  if (!forecastServer.loaded) await loadPairing();
  if (admin.value) await load();
});
// the key is gone for good once you leave: nothing keeps it
onUnmounted(() => (created.value = null));

const problem = (e: unknown) => (e instanceof PairingError ? e.message : explainError(e));

async function make() {
  busy.value = 'make';
  try {
    created.value = await createShareKey(toDraft(form.value));
    form.value = blank();
    await load();
  } catch (e) {
    await showAlert("Couldn't make the key", problem(e));
  } finally {
    busy.value = null;
  }
}

const shown = computed(() => (created.value && pairing.value ? sharePairing(created.value, pairing.value.url) : null));
const message = computed(() => (shown.value ? shareMessage(shown.value) : ''));
const qr = computed(() => qrImageSrc(created.value?.qr_svg));

async function shareIt() {
  const r = await shareText(message.value, 'CheapHunter Forecast share key');
  if (r === 'copied') await toast('Copied: paste it into a message');
}

async function copyIt() {
  await copyText(message.value);
  await toast('Copied');
}

async function done() {
  if (await confirmDialog('Done with this key?', "It won't be shown again. If they didn't get it, revoke it and make a new one.", 'Done')) created.value = null;
}

function edit(k: ShareKey) {
  if (editing.value === k.key_id) {
    editing.value = null;
    return;
  }
  editing.value = k.key_id;
  editForm.value = fromKey(k);
}

async function save(k: ShareKey) {
  busy.value = 'save';
  try {
    await updateShareKey(k.key_id, toDraft(editForm.value));
    editing.value = null;
    await toast('Saved. It applies right away.');
    await load();
  } catch (e) {
    await showAlert("Couldn't save", problem(e));
  } finally {
    busy.value = null;
  }
}

async function revoke(k: ShareKey) {
  if (
    !(await confirmDialog(
      `Revoke the key for ${k.label}?`,
      "It stops working right away: their app can't read anything from your server any more. You can make them a new key later.",
      'Revoke',
      true,
    ))
  )
    return;
  busy.value = 'revoke';
  try {
    await revokeShareKey(k.key_id);
    editing.value = null;
    await toast('Revoked');
    await load();
  } catch (e) {
    await showAlert("Couldn't revoke", problem(e));
  } finally {
    busy.value = null;
  }
}

/** The server's warning about a plain-http public address, in plain words. */
const httpWarning = (w: string) =>
  /internet/i.test(w)
    ? "Your server's public address uses plain http: over the internet, anyone along the way could read this key. Set up https on the server before sharing it."
    : "Your server's address uses plain http, which isn't encrypted. That's OK on your home network; set up https on the server before sharing beyond it.";

const scopeWords = computed(() => describeShareKey({ scopes: created.value?.scopes ?? [], properties: created.value?.properties ?? null, cameras: created.value?.cameras ?? null }, properties.value));
const keySub = (k: ShareKey) =>
  `${describeShareKey(k, properties.value)}\nMade ${dayOnly(k.created_at)} · ${k.last_used_at ? `last used ${dayOnly(k.last_used_at).toLowerCase()}` : 'not used yet'}`;
</script>

<template>
  <AppPage title="Share with someone">
    <template v-if="!pairing || !admin">
      <p class="pad t">
        Only the server's admin can share it. Pair this phone with the admin key (in the server's web control panel: Settings, "Pair CheapHunter (admin)") to make
        share keys here. Someone sent you a key? Go back and pair with it.
      </p>
    </template>

    <template v-else>
      <UiSection v-if="created && shown" title="Send this key">
        <div class="pad once">
          <p class="warn" role="alert">
            <b>This key is shown only now.</b> Once you tap Done or leave this screen, it can't be shown again. Anyone who has it can read what you ticked
            ({{ scopeWords }}), so send it only to {{ created.label }}.
          </p>
          <img v-if="qr" class="qr" :src="qr" alt="QR code with the share key" />
          <p v-else class="muted small">
            No QR code: the server's public address isn't set (web control panel: Settings, Server settings, Public address). Use Share or Copy instead; the message
            uses the address this phone reaches the server at.
          </p>
          <p v-if="created.pairing_warning" class="muted small">{{ httpWarning(created.pairing_warning) }}</p>
          <p class="muted small">
            Standing together? They scan the code in their Cheap Hunter app. Far away? Tap Share and pick how to send it (a text, an email): nothing is sent until you
            choose.
          </p>
          <UiButton title="Share…" icon="share-variant" @click="shareIt" />
          <UiButton title="Copy" kind="secondary" icon="content-copy" @click="copyIt" />
          <UiButton title="Done" kind="ghost" icon="check" @click="done" />
        </div>
      </UiSection>

      <p v-if="!created" class="pad t">
        Give a hunting buddy read-only access: they see only what you tick, never your settings or photos, and you can change or revoke it any time.
      </p>

      <UiSection v-if="!created" title="Make a share key">
        <div class="pad stack">
          <ShareKeyForm v-model="form" :properties="properties" :notice="notice" id-prefix="new" />
          <UiButton class="big" title="Make share key" icon="plus" :loading="busy === 'make'" :disabled="!!busy || !form.label.trim() || (!form.forecast && !form.activity)" @click="make" />
        </div>
      </UiSection>

      <UiSection title="Your share keys">
        <p v-if="loadError" class="pad t bad">{{ loadError }}</p>
        <p v-else-if="keys && !keys.length" class="pad t muted">No share keys yet.</p>
        <template v-for="k in keys ?? []" :key="k.key_id">
          <UiRow icon="shield-account-outline" :label="k.label" :sub="keySub(k)" class="keyrow" @click="edit(k)" />
          <div v-if="editing === k.key_id" class="pad stack edit">
            <ShareKeyForm v-model="editForm" :properties="properties" :notice="notice" :id-prefix="`k${k.key_id}`" />
            <UiButton title="Save changes" icon="content-save-outline" :loading="busy === 'save'" :disabled="!!busy" @click="save(k)" />
            <UiButton title="Revoke key" kind="danger" icon="trash-can-outline" :loading="busy === 'revoke'" :disabled="!!busy" @click="revoke(k)" />
          </div>
        </template>
      </UiSection>
    </template>

    <p class="muted note">
      A share key is read-only: it can't change settings, see photos or make other keys. Forecasts are a guess, not a promise, and shooting hours are approximate:
      check your state's regulations. Some states restrict sharing recent game sightings or trail-camera data during hunting season.
    </p>
  </AppPage>
</template>

<style scoped>
.t {
  margin: 0;
  padding-top: 12px;
  font-size: 14px;
  line-height: 20px;
}
.bad {
  color: var(--ch-danger);
}
.stack,
.once {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.big {
  min-height: 54px;
  font-size: 17px;
  margin-top: 6px;
}
.warn {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 14px;
  line-height: 20px;
}
.qr {
  width: 240px;
  height: 240px;
  align-self: center;
  background: #fff;
  padding: 10px;
  border-radius: 10px;
}
.small {
  margin: 0;
  font-size: 13px;
  line-height: 18px;
}
.keyrow :deep(.sub) {
  white-space: pre-line;
}
.edit {
  border-bottom: 1px solid var(--ch-line);
  background: var(--ch-soft);
}
.note {
  margin: 16px;
  font-size: 12px;
}
</style>
