<script setup lang="ts">
/**
 * Setup's last screen: connect the phone. A one-time code (a QR code, and 12 letters and numbers to type) is made as
 * the screen opens; the phone that uses it gets its own key, so the admin access key is never in the picture. While
 * it waits, the server is asked every few seconds, so the screen says when the phone is in.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import UiButton from '../../components/ui/UiButton.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { addressWords } from '../access';
import { createAdminClient, minSec, type PairCode } from '../admin';
import { origin } from '../host';
import { createSetupClient, isLoopHost } from '../setup';

const props = defineProps<{ /** The address saved in setup; '' when none was. */ address: string }>();
defineEmits<{ address: [] }>();
const POLL_MS = 3000;
const api = createAdminClient(origin());
const code = ref<PairCode | null>(null);
const left = ref(0);
const making = ref(false);
const problem = ref('');
const note = ref('');
const warning = ref('');
let gone = false;
let endsAt = 0;
let before: Set<number> | null = null;
let tick: ReturnType<typeof setInterval> | undefined;
let poll: ReturnType<typeof setInterval> | undefined;

function stop(say = '') {
  clearInterval(tick);
  clearInterval(poll);
  code.value = null;
  note.value = say;
}
async function look() {
  const r = await api.devices().catch(() => null);
  if (gone || !r || !code.value || r.codeLeft > 0) return;
  const added = r.devices.find((d) => before && !before.has(d.id));
  stop(added ? `Connected: ${added.label}` : 'That code was used or stopped working. Make a new one to connect a phone.');
}
async function make() {
  if (making.value) return;
  making.value = true;
  problem.value = '';
  try {
    before = await api.devices().then((r) => new Set(r.devices.map((d) => d.id)), () => null);
    const c = await api.pairCode();
    if (gone) return;
    stop();
    endsAt = Date.now() + c.expiresIn * 1000;
    left.value = c.expiresIn;
    code.value = c;
    tick = setInterval(() => {
      left.value = (endsAt - Date.now()) / 1000;
      if (left.value <= 0) stop('That code ran out. Make a new one when you’re ready.');
    }, 1000);
    poll = setInterval(look, POLL_MS);
  } catch (e) {
    problem.value = e instanceof HttpError && e.status === 404 ? 'Connect your phone later, in Settings › Connect your phone.' : `No code was made. ${e instanceof HttpError && e.status === 429 && e.detail ? e.detail : explainError(e)}`;
  } finally {
    making.value = false;
  }
}
onMounted(async () => {
  void make();
  if (!props.address) return;
  const r = await createSetupClient(origin()).checkAddress(props.address).catch(() => null);
  const w = addressWords(r?.problem || r?.warning);
  if (w.bad && !gone) warning.value = w.text;
});
onBeforeUnmount(() => {
  gone = true;
  stop();
});
/** The address to type in the app; '' when only this computer can open the one this page is on (localhost). */
const address = computed(() => {
  const u = code.value?.url || props.address || origin();
  try {
    return isLoopHost(new URL(u).hostname) ? '' : u;
  } catch {
    return '';
  }
});
</script>

<template>
  <section class="pairing" data-test="setup-pairing">
    <h2>Connect your phone</h2>
    <p v-if="warning" class="bad" role="alert" data-test="setup-pair-warning">{{ warning }}</p>
    <template v-if="code">
      <div class="code">
        <div v-if="code.qr" class="qr"><img :src="code.qr" alt="QR code to scan with the CheapHunter app" width="180" height="180" data-test="setup-qr" /></div>
        <div class="side">
          <p v-if="code.qr">Open CheapHunter on your phone, tap <b>Forecast</b>, then <b>Scan the code</b>.</p>
          <p v-else data-test="setup-noqr">No QR code yet: your server’s address isn’t set. <button class="link" type="button" data-test="setup-pair-address" @click="$emit('address')">Set the address</button></p>
          <template v-if="address">
            <p class="small">{{ code.qr ? 'Can’t scan, or setting up on the phone itself?' : 'Or, on your home Wi-Fi:' }} In the app tap <b>Forecast</b>, then <b>Type the address</b>, and enter:</p>
            <p class="typed"><span>{{ address }}</span><code data-test="setup-pair-code">{{ code.code }}</code></p>
          </template>
          <p v-if="code.qr || address" class="small" role="timer" data-test="setup-pair-left">Works once, for {{ minSec(left) }} more.</p>
        </div>
      </div>
    </template>
    <p v-else-if="making" role="status">Making a code…</p>
    <template v-else>
      <p v-if="note" role="status" data-test="setup-pair-note">{{ note }}</p>
      <p v-if="problem" class="bad" role="alert" data-test="setup-pair-problem">{{ problem }}</p>
      <UiButton :title="note.startsWith('Connected') ? 'Connect another' : 'Make a new code'" kind="secondary" icon="qrcode-scan" type="button" data-test="setup-pair-again" @click="make" />
    </template>
  </section>
</template>

<style scoped>
.pairing {
  margin: 0 0 22px;
}
h2 {
  margin: 0 0 8px;
  font-size: 17px;
}
p {
  margin: 0 0 10px;
}
.code {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}
.qr {
  flex: none;
  align-self: flex-start;
  margin: 0 auto;
  padding: 8px;
  border: 1px solid var(--ch-line);
  border-radius: 8px;
  background: #fff;
  line-height: 0;
}
.side {
  flex: 1 1 240px;
  min-width: 0;
}
.small {
  font-size: 13px;
  color: var(--ch-sub);
}
.typed {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 14px;
}
.typed code {
  font-size: 18px;
  font-weight: 700;
}
.typed > * {
  overflow-wrap: anywhere;
  user-select: all;
  -webkit-user-select: all;
}
.link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.bad {
  color: var(--ch-danger);
}
</style>
