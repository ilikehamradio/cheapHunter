<script setup lang="ts">
/**
 * Settings › Connect your phone, in the new pages. One button makes a one-time code (a QR code and 12 letters and
 * numbers, good for 10 minutes): the phone or tablet that uses it gets its own key, which can be removed below.
 * The admin access key is never asked for or shown here. While a code waits, the list is checked every few seconds,
 * so the code closes by itself once it's used. Removing a device takes it off the list at once (back if the server
 * says no). Nothing blocks the screen.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { fmtDay } from '../../lib/serverPhotos';
import { createAdminClient, deviceLine, minSec, type Device, type PairCode } from '../admin';
import { origin } from '../host';

const POLL_MS = 3000;

const router = useIonRouter();
const api = createAdminClient(origin());
const devices = ref<Device[] | null>(null);
const loading = ref(false);
const error = ref('');
/** What just happened, in one line ("Connected: Tablet"). */
const note = ref('');
const code = ref<PairCode | null>(null);
const left = ref(0);
const making = ref(false);
const removing = reactive(new Set<number>());
let before = new Set<number>();
let endsAt = 0;
let tick: ReturnType<typeof setInterval> | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
let open = false;

const day = (ymd: string) => fmtDay(ymd).replace(/^[A-Z][a-z]{2}, /, '');
/** A server answer in plain words; its own sentence when it sent one (too many codes: wait a few minutes). */
const why = (e: unknown) => (e instanceof HttpError && (e.status === 429 || e.status === 409) && e.detail ? e.detail : e instanceof HttpError ? explainError(e) : e instanceof Error && /didn’t send a code/.test(e.message) ? e.message : explainError(e));

function stopCode(say = '') {
  if (tick) clearInterval(tick);
  if (poll) clearInterval(poll);
  tick = poll = null;
  code.value = null;
  if (say) note.value = say;
}

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const r = await api.devices();
    if (!open) return null;
    // a device being removed stays off the list until the server has answered
    devices.value = r.devices.filter((d) => !removing.has(d.id));
    if (!quiet) error.value = '';
    return r;
  } catch (e) {
    if (!quiet) error.value = explainError(e);
    return null;
  } finally {
    loading.value = false;
  }
}

async function newCode() {
  if (making.value) return;
  making.value = true;
  error.value = '';
  note.value = '';
  try {
    const c = await api.pairCode();
    stopCode();
    before = new Set((devices.value ?? []).map((d) => d.id));
    endsAt = Date.now() + c.expiresIn * 1000;
    left.value = c.expiresIn;
    code.value = c;
    tick = setInterval(() => {
      left.value = (endsAt - Date.now()) / 1000;
      if (left.value <= 0) stopCode('That code ran out. Make a new one when you’re ready.');
    }, 1000);
    poll = setInterval(async () => {
      const r = await load(true);
      if (!r || !code.value || r.codeLeft > 0) return;
      const added = r.devices.find((d) => !before.has(d.id));
      stopCode(added ? `Connected: ${added.label}` : 'That code was replaced or stopped working. Make a new one.');
    }, POLL_MS);
  } catch (e) {
    error.value = `No code was made. ${why(e)}`;
  } finally {
    making.value = false;
  }
}

async function cancel() {
  stopCode();
  try {
    await api.cancelPairCode();
  } catch {
    // it runs out by itself
  }
}

async function remove(d: Device) {
  if (removing.has(d.id) || !devices.value) return;
  const at = devices.value.indexOf(d);
  removing.add(d.id);
  devices.value = devices.value.filter((x) => x.id !== d.id);
  error.value = '';
  try {
    await api.removeDevice(d.id);
    note.value = `Removed: ${d.label}. It’s signed out.`;
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) {
      // back where it was, with the reason
      const list = [...(devices.value ?? [])];
      if (!list.some((x) => x.id === d.id)) list.splice(Math.min(Math.max(at, 0), list.length), 0, d);
      devices.value = list;
      error.value = `${d.label} wasn’t removed. ${explainError(e)}`;
    }
  } finally {
    removing.delete(d.id);
  }
}

onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  // a code still waiting keeps working for its 10 minutes; this screen just stops watching it
  stopCode();
});

const address = computed(() => code.value?.url || origin());
</script>

<template>
  <AppPage title="Connect your phone">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p class="lead">
      The CheapHunter app on your phone or tablet can show this server’s forecast and photos and change its settings. Each device gets its own key, and you can remove it here anytime. Connect only your own devices.
    </p>
    <p v-if="error" class="err" role="alert" data-test="connect-error">{{ error }}</p>

    <UiCols>
      <div v-if="code" class="code card" data-test="connect-code">
        <div v-if="code.qr" class="qr"><img :src="code.qr" alt="QR code to scan with the CheapHunter app" width="180" height="180" /></div>
        <div class="code-side">
          <div class="code-top">
            <code class="num" data-test="connect-num">{{ code.code }}</code>
            <div class="left" role="timer" data-test="connect-left">
              <b>{{ minSec(left) }}</b>
              <span>left, works once</span>
            </div>
          </div>
          <ol class="steps">
            <li v-if="code.qr">Open CheapHunter, tap <b>Forecast</b>, then <b>Scan the code</b>.</li>
            <li v-else data-test="connect-noqr">Open CheapHunter, tap <b>Forecast</b>, then <b>Type the address</b>. Enter <b class="addr">{{ address }}</b> and the code above.</li>
            <li>No app? In a browser, open <b class="addr">{{ address }}</b> and type the code to sign in.</li>
          </ol>
          <div class="code-btns">
            <UiButton title="New code" kind="secondary" icon="refresh" :loading="making" data-test="connect-again" @click="newCode" />
            <UiButton title="Stop code" kind="ghost" icon="close" data-test="connect-cancel" @click="cancel" />
          </div>
        </div>
      </div>
      <div v-else class="go">
        <UiButton title="Connect a phone or tablet" icon="qrcode-scan" :loading="making" data-test="connect-go" @click="newCode" />
        <p v-if="note" class="note" role="status" data-test="connect-note">{{ note }}</p>
      </div>

      <UiSection v-if="devices" title="Added devices">
        <div v-for="d in devices" :key="d.id" class="dev" :data-test="`device-${d.id}`">
          <div class="dev-body">
            <div class="dev-name">{{ d.label }}<span v-if="d.thisOne" class="this"> (this one)</span></div>
            <div class="dev-sub">{{ deviceLine(d, day) }}</div>
          </div>
          <button v-if="!d.thisOne" class="rm" type="button" :aria-label="`Remove ${d.label}`" :data-test="`device-remove-${d.id}`" @click="remove(d)">Remove</button>
        </div>
        <p v-if="!devices.length" class="none" data-test="connect-none">None yet. A phone or tablet you connect shows up here.</p>
      </UiSection>
      <template #more>
        <UiSection title="More">
          <UiRow label="Share with a hunting buddy" sub="A read-only key: they can look, not change anything" icon="share-variant-outline" data-test="connect-share" @click="router.push('/forecast/share')" />
          <UiRow label="The server’s address and access key" sub="Sharing &amp; access" icon="key-outline" data-test="connect-usual" @click="router.push('/settings/sharing')" />
        </UiSection>
      </template>
    </UiCols>
  </AppPage>
</template>

<style scoped>
.lead {
  color: var(--ch-sub);
  margin: 14px 20px 0;
  font-size: 14px;
}
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.go {
  margin: 16px 16px 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.note {
  margin: 0;
  font-size: 14px;
  color: var(--ch-ink);
}
.card {
  margin: 16px 16px 0;
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  padding: 14px;
}
.code {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: flex-start;
}
.qr {
  flex: none;
  margin: 0 auto;
  background: #fff;
  padding: 8px;
  border-radius: 8px;
  line-height: 0;
}
.code-side {
  flex: 1 1 260px;
  min-width: 0;
}
.code-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.num {
  font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0.5px;
  white-space: nowrap;
  user-select: all;
  -webkit-user-select: all;
}
.left {
  flex: none;
  text-align: right;
  font-size: 12px;
  color: var(--ch-sub);
}
.left b {
  display: block;
  font-size: 20px;
  color: var(--ch-ink);
  font-variant-numeric: tabular-nums;
}
.steps {
  margin: 12px 0 0;
  padding-left: 20px;
  font-size: 14px;
}
.steps li + li {
  margin-top: 6px;
}
.addr {
  overflow-wrap: anywhere;
}
.code-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}
.dev {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.dev-body {
  flex: 1;
  min-width: 0;
}
.dev-name {
  font-size: 15px;
  overflow-wrap: anywhere;
}
.this {
  color: var(--ch-sub);
}
.dev-sub {
  font-size: 12px;
  color: var(--ch-sub);
  margin-top: 2px;
}
.rm {
  flex: none;
  border: 0;
  border-radius: 10px;
  padding: 8px 12px;
  background: var(--ch-danger-soft);
  color: var(--ch-danger-ink);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}
.none {
  color: var(--ch-sub);
  margin: 0;
  padding: 14px;
  font-size: 14px;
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
