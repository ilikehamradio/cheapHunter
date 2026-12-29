<script setup lang="ts">
/**
 * Settings › Sharing & access: read-only keys for a buddy (the app's Share screen), the address
 * phones use to reach this server, and the admin access key. The key is asked for only when Show is tapped, is kept
 * in memory only, and is gone when the screen is left. A new key asks first: it signs every phone and browser out.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { useUnsaved } from '../../composables/unsaved';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { copyText } from '../../lib/platform/share';
import { checkAddress, createAccessClient, type Address } from '../access';
import { origin } from '../host';

const router = useIonRouter();
const api = createAccessClient(origin());
const address = ref<Address | null>(null);
const typed = ref('');
const loading = ref(false);
const error = ref('');
const savingUrl = ref(false);
const urlProblem = ref('');
const urlNote = ref('');
const key = ref('');
const keyNote = ref('');
const keyBusy = ref(false);
const asking = ref(false);
const rotating = ref(false);
let open = false;

async function load() {
  loading.value = true;
  try {
    const a = await api.address();
    if (!open) return;
    address.value = a;
    typed.value = a.url;
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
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
  key.value = '';
  keyNote.value = '';
  asking.value = false;
});

useUnsaved(() => !!address.value && typed.value.trim() !== address.value.url, () => (typed.value = address.value?.url ?? ''));
async function saveUrl() {
  if (savingUrl.value || !address.value) return;
  urlNote.value = '';
  const c = checkAddress(typed.value);
  if ('problem' in c) return void (urlProblem.value = c.problem);
  urlProblem.value = '';
  if (c.url === address.value.url) return void (urlNote.value = 'Nothing to save: it’s as it was.');
  savingUrl.value = true;
  try {
    address.value = await api.saveAddress(c.url);
    typed.value = address.value.url;
    urlNote.value = 'Saved.';
  } catch (e) {
    urlProblem.value = `Not saved. ${e instanceof HttpError && e.detail ? e.detail.replace(/^public_url: /, '') : explainError(e)}`;
  } finally {
    savingUrl.value = false;
  }
}

async function showKey() {
  if (key.value) return void (key.value = '');
  if (keyBusy.value) return;
  keyBusy.value = true;
  keyNote.value = '';
  try {
    const k = await api.showKey();
    if (!open) return;
    if ('key' in k) key.value = k.key;
    else keyNote.value = k.hidden;
  } catch (e) {
    keyNote.value = explainError(e);
  } finally {
    keyBusy.value = false;
  }
}
async function copyKey() {
  if (!key.value) return;
  try {
    await copyText(key.value);
    keyNote.value = 'Copied. Paste it only where you sign in yourself.';
  } catch {
    keyNote.value = 'Couldn’t copy it. Press and hold the key to select it.';
  }
}
async function newKey() {
  if (rotating.value) return;
  rotating.value = true;
  keyNote.value = '';
  try {
    await api.newKey();
    asking.value = false;
    key.value = '';
    keyNote.value = 'New access key made. This browser stays signed in; connect your other phones and browsers again.';
  } catch (e) {
    keyNote.value = e instanceof HttpError && e.status === 409 && e.detail ? `No new key: ${e.detail.replace(/\.$/, '')}.` : `No new key was made. ${explainError(e)}`;
    asking.value = false;
  } finally {
    rotating.value = false;
  }
}
</script>

<template>
  <AppPage title="Sharing & access">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="sharing-error">{{ error }}</p>
    <UiCols>
      <UiSection title="For a hunting buddy">
        <UiRow label="Share your forecast" sub="Read-only keys: they can look, not change anything" icon="share-variant-outline" data-test="sharing-keys" @click="router.push('/forecast/share')" />
      </UiSection>
      <UiSection title="For your own phones">
        <UiRow label="Connect a phone or tablet" sub="A one-time code; each device gets its own key" icon="qrcode-scan" data-test="sharing-connect" @click="router.push('/settings/phone')" />
      </UiSection>

      <UiSection v-if="address" title="This server’s address">
        <form class="block" data-test="address-form" @submit.prevent="saveUrl">
          <div class="line">
            <input v-model="typed" class="ch-input" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="This server’s address" placeholder="https://forecast.example.com" data-test="address" />
            <UiButton title="Save" :loading="savingUrl" data-test="address-save" />
          </div>
          <p class="hint">The address your phone uses to reach this server. It goes into the QR code. Use https://.</p>
          <p v-if="address.warning" class="warn" data-test="address-warning">{{ address.warning }}</p>
          <p v-if="urlProblem" class="err in" role="alert" data-test="address-problem">{{ urlProblem }}</p>
          <p v-if="urlNote" class="hint ok" role="status" data-test="address-note">{{ urlNote }}</p>
        </form>
      </UiSection>
      <template #more>
        <UiSection title="Your admin access key">
          <div class="block">
            <p class="say">It can change everything on this server. Never send it to anyone: for a buddy, share your forecast instead.</p>
            <code v-if="key" class="key" data-test="key">{{ key }}</code>
            <div class="btns">
              <UiButton :title="key ? 'Hide' : 'Show'" kind="secondary" :icon="key ? 'eye-off-outline' : 'eye'" :loading="keyBusy" data-test="key-show" @click="showKey" />
              <UiButton v-if="key" title="Copy" kind="secondary" icon="content-copy" data-test="key-copy" @click="copyKey" />
              <span class="grow" />
              <UiButton v-if="!asking" title="New key" kind="ghost" icon="refresh" data-test="key-new" @click="asking = true" />
            </div>
            <div v-if="asking" class="ask" data-test="key-ask">
              <p>A new access key signs out every phone and browser that uses the old one. Share keys and added devices keep working.</p>
              <div class="btns">
                <UiButton title="Make a new key" kind="danger" :loading="rotating" data-test="key-new-yes" @click="newKey" />
                <UiButton title="Cancel" kind="ghost" data-test="key-new-no" @click="asking = false" />
              </div>
            </div>
            <p v-if="keyNote" class="hint ok" role="status" data-test="key-note">{{ keyNote }}</p>
          </div>
        </UiSection>
      </template>
    </UiCols>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.err.in {
  margin: 10px 0 0;
}
.block {
  padding: 12px 14px;
}
.line {
  display: flex;
  gap: 10px;
  align-items: center;
}
.line .ch-input {
  flex: 1;
  min-width: 0;
}
.line .ui-btn {
  flex: none;
}
.hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.ok {
  font-size: 14px;
  color: var(--ch-ink);
}
.warn {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--ch-accent);
}
.say {
  margin: 0 0 12px;
  font-size: 14px;
}
.key {
  display: block;
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  background: var(--ch-soft);
  font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
  font-size: 14px;
  overflow-wrap: anywhere;
  user-select: all;
  -webkit-user-select: all;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.grow {
  flex: 1;
}
.ask {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  font-size: 14px;
}
.ask p {
  margin: 0 0 12px;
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
