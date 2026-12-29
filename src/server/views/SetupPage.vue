<script setup lang="ts">
/**
 * First-run setup: what a new owner sees first. One question per screen, plain words, Back on every
 * screen after the first, and nothing that needs technical knowledge. The first screen proves this is the owner (the
 * setup code, or the home network); the server then signs this browser in, and each later screen saves with the same
 * calls as its Settings screen. The location is required: there's no forecast without it.
 */
import { IonContent, IonPage, useIonRouter } from '@ionic/vue';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import UiButton from '../../components/ui/UiButton.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { copyText } from '../../lib/platform/share';
import { addressWords, checkAddress, createAccessClient } from '../access';
import { animalsOff, createAdminClient, zoneGroups, type Animal } from '../admin';
import { origin, startHost } from '../host';
import { createModelsClient, percent, summary, type Models } from '../models';
import DriveSteps from '../parts/DriveSteps.vue';
import SetupPairing from '../parts/SetupPairing.vue';
import { createPhotosClient, gb, type Keeping } from '../photos';
import { parseSpot, spotText } from '../places';
import { setupGate } from '../router';
import { afterSetup, cleanCode, createSetupClient, firstZone, keyFileText, phoneAddresses, printKey, WAYS, type Found, type SetupInfo, type SetupStatus, type Way } from '../setup';

type Step = 'wait' | 'claim' | 'taken' | 'location' | 'zone' | 'phone' | 'drive' | 'photos' | 'animals' | 'models' | 'key';
const ALL: Step[] = ['location', 'zone', 'phone', 'drive', 'photos', 'animals', 'models', 'key'];

const router = useIonRouter();
const route = useRoute();
const api = createSetupClient(origin());
const step = ref<Step>('wait');
const status = ref<SetupStatus | null>(null);
const info = ref<SetupInfo | null>(null);
const busy = ref('');
const problem = ref('');
/** The steps of this server: the drive one only on a Raspberry Pi or with a drive plugged in. */
const order = computed(() => ALL.filter((s) => s !== 'drive' || info.value?.askDrive));
const at = computed(() => order.value.indexOf(step.value));
const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}${/[.!?]$/.test(e.detail) ? '' : '.'}` : explainError(e));

function go(s: Step) {
  problem.value = '';
  step.value = s;
  if (s === 'drive') void loadDrive();
  if (s === 'photos') void lookForPhotos();
  if (s === 'animals') void loadAnimals();
  if (s === 'models') void loadModels();
  else stopModels();
  if (s === 'key') void loadKey();
}
const next = () => go(order.value[at.value + 1] ?? 'key');
const back = () => go(order.value[Math.max(0, at.value - 1)]);

/** One save at a time: the button spins, a refusal is said under the question, and the screen stays. */
async function save(fn: () => Promise<unknown>) {
  if (busy.value) return;
  busy.value = 'save';
  problem.value = '';
  try {
    await fn();
    next();
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}

// ---------------------------------------------------------------- the owner
const code = ref('');
async function begin() {
  try {
    const st = await api.status();
    status.value = st;
    if (!st.claimed) {
      code.value = cleanCode(route.query.code);
      if (st.lockedMinutes) problem.value = `Too many wrong codes. Try again in ${st.lockedMinutes} ${st.lockedMinutes === 1 ? 'minute' : 'minutes'}.`;
      step.value = 'claim';
      return;
    }
    setupGate.needed = false;
    if (!st.signedIn) return void (step.value = 'taken');
    await enter();
  } catch (e) {
    problem.value = explainError(e);
    step.value = 'claim';
  }
}
async function enter() {
  info.value = await api.info();
  spot.value = spotText(info.value.spot);
  zone.value = firstZone(info.value, deviceZone()).zone;
  const p = phoneAddresses(info.value, location);
  Object.assign(phone, { mode: p.first, home: p.home, away: p.away, typing: !p.home });
  go(info.value.finished ? 'key' : 'location');
}
async function claim(withCode: boolean) {
  if (busy.value) return;
  const c = withCode ? cleanCode(code.value) : '';
  if (withCode && !c) return void (problem.value = 'Enter the setup code. It looks like ABC-DEF-GHJ.');
  busy.value = 'claim';
  problem.value = '';
  try {
    await api.claim(c);
    code.value = '';
    setupGate.needed = false;
    history.replaceState(history.state, '', location.pathname); // the code is used up: keep it out of the address bar
    await startHost(); // the server signed this browser in: the owner's screens open from here on
    await enter();
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}

// ---------------------------------------------------------------- 1: where the cameras are
const spot = ref('');
const locating = ref(false);
const rut = ref<{ label: string; date: string } | null>(null);
const canLocate = typeof window !== 'undefined' && window.isSecureContext && !!navigator.geolocation;
function useMine() {
  if (locating.value) return;
  locating.value = true;
  problem.value = '';
  navigator.geolocation.getCurrentPosition(
    (g) => {
      locating.value = false;
      spot.value = `${Math.round(g.coords.latitude * 100) / 100}, ${Math.round(g.coords.longitude * 100) / 100}`;
    },
    (e) => {
      locating.value = false;
      problem.value = e.code === 1 ? 'Location access was turned down. Paste the two numbers instead, or allow location for this page.' : 'Couldn’t get your location. Paste the two numbers instead.';
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
  );
}
function saveSpot() {
  const s = parseSpot(spot.value);
  if ('empty' in s) return void (problem.value = 'Add your location to go on: sunrise, sunset, the weather and the rut date all come from it.');
  if ('problem' in s) return void (problem.value = s.problem);
  void save(async () => {
    rut.value = await api.saveSpot(s.spot.lat, s.spot.lon);
  });
}

// ---------------------------------------------------------------- 2: the time zone
const zone = ref('');
const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
};
const zones = computed(() => zoneGroups(info.value?.zones ?? []));
const zoneGuessed = computed(() => !!info.value && firstZone(info.value, deviceZone()).guessed && zone.value === deviceZone());
function saveZone() {
  const i = info.value;
  if (!i) return;
  if (!zone.value) return void (problem.value = 'Choose a time zone.');
  if (i.tzFixed || (i.tzSaved && zone.value === i.tz)) return next();
  void save(async () => {
    await api.saveZone(zone.value);
    Object.assign(i, { tz: zone.value, tzSaved: true });
  });
}

// ---------------------------------------------------------------- 3: where the phone will use it
const phone = reactive({ mode: 'home' as 'home' | 'away', home: '', away: '', typing: false, note: '', bad: false });
let checking = 0;
let typing: ReturnType<typeof setTimeout> | undefined;
/** While typing: the old note goes at once (so nothing moves under a finger on its way to Continue), the new check a moment later. */
function typedPhone() {
  phone.note = '';
  clearTimeout(typing);
  typing = setTimeout(checkPhone, 400);
}
async function checkPhone() {
  const mine = ++checking;
  const u = (phone.mode === 'home' ? phone.home : phone.away).trim();
  phone.note = '';
  phone.bad = false;
  const c = checkAddress(u);
  if (!u || 'problem' in c) return;
  try {
    const r = await api.checkAddress(c.url);
    if (mine !== checking) return;
    const w = addressWords(r.problem || r.warning);
    // at home the mild "http:// isn't encrypted" note is said under the address already; only real problems show
    if (w.text && (phone.mode === 'away' || w.bad || r.problem)) Object.assign(phone, { note: w.text, bad: w.bad || !!r.problem });
  } catch {
    // the check is a courtesy: saving says what's wrong
  }
}
function pickPhone(mode: 'home' | 'away') {
  phone.mode = mode;
  problem.value = '';
  void checkPhone();
}
function savePhone() {
  const c = checkAddress(phone.mode === 'home' ? phone.home : phone.away);
  if ('problem' in c) return void (problem.value = c.problem);
  if (!c.url) return void (problem.value = phone.mode === 'home' ? 'Type the address your home devices use for this server, or choose “Set it later”.' : 'Type your web address, or choose “Set it later”.');
  void save(async () => {
    await api.saveAddress(c.url);
    if (info.value) info.value.address = c.url;
  });
}

// ---------------------------------------------------------------- a drive for the photos (a Raspberry Pi, or one is plugged in)
const photosApi = createPhotosClient(origin());
/** null: still asking; '': the server couldn't say. */
const drive = ref<Keeping | null | ''>(null);
async function loadDrive() {
  drive.value = null;
  drive.value = await photosApi.keeping().catch(() => '' as const);
}
async function useDrive() {
  if (busy.value) return;
  busy.value = 'drive';
  problem.value = '';
  try {
    await photosApi.keepHere();
    // the photos are read from there now: the next step looks there
    const i = await api.info().catch(() => null);
    if (i && info.value) Object.assign(info.value, { source: i.source, local: i.local });
    await loadDrive();
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}

// ---------------------------------------------------------------- 4: the photos
const found = ref<Found | null>(null);
const way = ref<Way>('');
async function lookForPhotos() {
  const i = info.value;
  if (!i) return;
  found.value = null;
  busy.value = 'look';
  try {
    found.value = await api.found(i.source);
  } catch (e) {
    found.value = { ok: false, error: why(e), photos: 0, cameras: [] };
  } finally {
    busy.value = '';
  }
}
function pickWay(k: Way) {
  way.value = k;
  next();
}

// ---------------------------------------------------------------- 5: the animals
const admin = createAdminClient(origin());
const animals = ref<Animal[] | null>(null);
let animalsWere = '';
async function loadAnimals() {
  animals.value = null;
  try {
    animals.value = (await admin.animals()).species.map((a) => ({ ...a }));
    animalsWere = JSON.stringify(animalsOff(animals.value));
  } catch {
    animals.value = [];
  }
}
function saveAnimals() {
  const off = animalsOff(animals.value ?? []);
  if (!animals.value?.length || JSON.stringify(off) === animalsWere) return next();
  void save(() => admin.saveAnimalsOff(off));
}

// ---------------------------------------------------------------- 6: finding animals in photos
const modelsApi = createModelsClient(origin());
const models = ref<Models | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
const stopModels = () => (clearTimeout(timer), clearTimeout(typing));
async function loadModels() {
  stopModels();
  try {
    models.value = await modelsApi.get();
  } catch {
    // shown as "later, in Settings"
  }
  if (step.value === 'models' && models.value?.job.state === 'running') timer = setTimeout(loadModels, 2000);
}
async function download() {
  if (busy.value) return;
  busy.value = 'models';
  problem.value = '';
  try {
    models.value = await modelsApi.download();
    timer = setTimeout(loadModels, 1500);
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
const model = computed(() => (models.value ? summary(models.value) : null));
onBeforeUnmount(stopModels);

// ---------------------------------------------------------------- 7: the key
const key = ref('');
const keyNote = ref('');
const shown = ref(false);
const saved = ref(false);
const copied = ref('');
async function loadKey() {
  key.value = '';
  keyNote.value = '';
  shown.value = false;
  try {
    const k = await createAccessClient(origin()).showKey();
    if ('key' in k) key.value = k.key;
    else keyNote.value = k.hidden;
  } catch (e) {
    keyNote.value = explainError(e);
  }
}
async function copyKey() {
  try {
    await copyText(key.value);
    copied.value = 'Copied. Paste it into your password manager or notes.';
  } catch {
    shown.value = true;
    copied.value = 'Couldn’t copy it. It’s shown above: select it and copy it by hand.';
  }
}
function keyFile() {
  const url = URL.createObjectURL(new Blob([keyFileText(key.value, info.value?.address || origin())], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cheaphunter-forecast-admin-key.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  saved.value = true;
}
const canPrint = typeof window !== 'undefined' && typeof window.print === 'function';
let endPrint = () => {};
function print() {
  endPrint = printKey(key.value, info.value?.address || origin());
  saved.value = true;
}
onBeforeUnmount(() => endPrint());
async function finish() {
  if (busy.value) return;
  busy.value = 'finish';
  try {
    await api.finish();
  } catch {
    // the forecast opens anyway; setup can be opened again
  }
  key.value = '';
  busy.value = '';
  router.navigate(afterSetup(way.value), 'root', 'replace');
}

onMounted(begin);
</script>

<template>
  <ion-page>
    <ion-content>
      <main class="setup" data-test="setup">
        <p class="brand">CheapHunter Forecast</p>
        <p v-if="at >= 0" class="count" data-test="setup-count">Step {{ at + 1 }} of {{ order.length }}</p>

        <p v-if="step === 'wait'" role="status">One moment…</p>

        <!-- 0: this is the owner -->
        <template v-else-if="step === 'claim'">
          <h1>Welcome</h1>
          <p>Let’s get your trail-camera server ready. It takes about two minutes.</p>
          <template v-if="status?.home && !code">
            <p class="ok" data-test="setup-home">You’re on the same home network as the server, so you don’t need a setup code.</p>
            <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
            <div class="btns"><UiButton title="Set up this server" :loading="busy === 'claim'" data-test="setup-claim-home" @click="claim(false)" /></div>
          </template>
          <form v-else @submit.prevent="claim(true)">
            <label class="q" for="setup-code">Setup code</label>
            <input id="setup-code" v-model="code" class="ch-input code" type="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="40" placeholder="ABC-DEF-GHJ" data-test="setup-code" />
            <p class="hint">It’s at the end of the setup link your server showed when it was installed. The code works once.</p>
            <p v-if="status && !status.home && status.why" class="hint">Setup without a code only works from a phone or computer on the server’s home network. {{ status.why }}</p>
            <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
            <div class="btns"><UiButton title="Continue" :loading="busy === 'claim'" :disabled="!!status?.lockedMinutes" data-test="setup-claim" /></div>
          </form>
        </template>

        <template v-else-if="step === 'taken'">
          <h1>This server is already set up</h1>
          <p>Sign in with its admin access key: you saved it at the end of setup.</p>
          <div class="btns"><UiButton title="Sign in" data-test="setup-signin" @click="router.navigate('/signin', 'root', 'replace')" /></div>
        </template>

        <!-- 1 -->
        <form v-else-if="step === 'location'" @submit.prevent="saveSpot">
          <h1>Where are your cameras?</h1>
          <p>Sunrise and sunset, shooting light, the weather and the usual rut date for your area all come from this. A rough spot is fine: it’s rounded to about half a mile.</p>
          <div v-if="canLocate" class="btns first"><UiButton :title="locating ? 'Finding you…' : 'Use my location'" kind="secondary" icon="crosshairs-gps" type="button" :loading="locating" data-test="setup-locate" @click="useMine" /></div>
          <label class="q" for="setup-spot">{{ canLocate ? 'Not at the cameras? Paste the spot' : 'Paste the spot' }}</label>
          <input id="setup-spot" v-model="spot" class="ch-input" type="text" inputmode="text" autocomplete="off" placeholder="33.30, -108.45" data-test="setup-spot" />
          <p class="hint">In a maps app, press and hold your hunting spot, copy the two numbers it shows, and paste them here.</p>
          <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
          <div class="btns"><UiButton title="Continue" :loading="busy === 'save'" data-test="setup-next" /></div>
          <button class="quiet" type="button" data-test="setup-restore" @click="router.push('/settings/backup?from=setup')">Moving from another server? Restore a backup instead</button>
        </form>

        <!-- 2 -->
        <template v-else-if="step === 'zone' && info">
          <h1>What time zone are the cameras in?</h1>
          <p>Photo times, sunrise and the forecast all use it.</p>
          <p v-if="info.tzFixed" class="ok" data-test="setup-zone-fixed">It’s set on the server already: {{ info.tz.replace(/_/g, ' ') }}.</p>
          <template v-else>
            <select v-model="zone" class="pick" aria-label="Time zone" data-test="setup-zone">
              <optgroup v-for="g in zones" :key="g.label" :label="g.label">
                <option v-for="z in g.zones" :key="z.value" :value="z.value">{{ z.label }}</option>
              </optgroup>
            </select>
            <p v-if="zoneGuessed" class="hint">We picked it from this device. Change it if the cameras are somewhere else.</p>
          </template>
          <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
          <div class="btns">
            <UiButton title="Continue" :loading="busy === 'save'" data-test="setup-next" @click="saveZone" />
            <UiButton title="Back" kind="ghost" data-test="setup-back" @click="back" />
          </div>
        </template>

        <!-- 3 -->
        <form v-else-if="step === 'phone'" @submit.prevent="savePhone">
          <h1>Where will your phone use it?</h1>
          <p>The CheapHunter app reaches your server at its address.</p>
          <div class="choices" role="radiogroup" aria-label="Where will your phone use it?">
            <button type="button" class="choice" role="radio" :aria-checked="phone.mode === 'home'" :class="{ on: phone.mode === 'home' }" data-test="setup-phone-home" @click="pickPhone('home')"><b>Only at home, on my Wi-Fi</b><span>Easiest. Not sure? Pick this one.</span></button>
            <button type="button" class="choice" role="radio" :aria-checked="phone.mode === 'away'" :class="{ on: phone.mode === 'away' }" data-test="setup-phone-away" @click="pickPhone('away')"><b>Anywhere</b><span>I have a web address for it, like https://forecast.example.com.</span></button>
          </div>
          <template v-if="phone.mode === 'home'">
            <p v-if="!phone.typing" class="where" data-test="setup-phone-shown">
              <span>Your phone will use <b>{{ phone.home }}</b></span>
              <button class="quiet inline" type="button" data-test="setup-phone-change" @click="phone.typing = true">Change</button>
            </p>
            <template v-else>
              <label class="q" for="setup-home">Address on your Wi-Fi</label>
              <input id="setup-home" v-model="phone.home" class="ch-input" type="text" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="http://192.168.0.50:8911" data-test="setup-phone-address" @input="typedPhone" />
              <p class="hint">Your router’s list of devices shows this computer’s address.</p>
            </template>
            <p class="hint">Only on your home Wi-Fi. The connection there isn’t encrypted, so the app asks you to OK it once.</p>
          </template>
          <template v-else>
            <label class="q" for="setup-away">Your web address</label>
            <input id="setup-away" v-model="phone.away" class="ch-input" type="text" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="https://forecast.example.com" data-test="setup-phone-address" @input="typedPhone" />
            <p class="hint">It should start with https://. Don’t have one? Pick “Only at home” now; the How to pages show how to get one later.</p>
          </template>
          <p v-if="phone.note" :class="phone.bad ? 'bad' : 'hint'" data-test="setup-phone-note">{{ phone.note }}</p>
          <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
          <div class="btns">
            <UiButton title="Continue" :loading="busy === 'save'" data-test="setup-next" />
            <UiButton title="Back" kind="ghost" type="button" data-test="setup-back" @click="back" />
          </div>
          <button class="quiet" type="button" data-test="setup-phone-later" @click="next">Set it later</button>
        </form>

        <!-- only on a Raspberry Pi, or with a drive plugged in -->
        <template v-else-if="step === 'drive'">
          <h1>Use an external drive for photos</h1>
          <p v-if="drive === null" role="status">Looking for a drive…</p>
          <p v-else-if="!drive" data-test="setup-drive-later">You can set this up later, in Settings › Photos & storage.</p>
          <template v-else>
            <p v-if="drive.drive.pi">This server is a <b>{{ drive.drive.model || 'Raspberry Pi' }}</b>. Its own memory card is small and wears out, so photos are best kept on a USB flash drive or hard drive.</p>
            <template v-if="drive.drive.present">
              <ul class="cams" data-test="setup-drive">
                <li><span>Drive</span><b>{{ drive.drive.label || 'Connected' }}{{ drive.drive.fs ? ` (${drive.drive.fs})` : '' }}</b></li>
                <li v-if="drive.drive.free"><span>Free space</span><b>{{ gb(drive.drive.free) }}{{ drive.drive.total ? ` of ${gb(drive.drive.total)}` : '' }}</b></li>
                <li v-if="drive.health"><span>Health</span><b :class="{ bad: !drive.healthOk }">{{ drive.health }}</b></li>
              </ul>
              <p v-if="drive.drive.low" class="bad" role="alert">The drive is almost full. New photos may not fit. Move old ones off it, or use a bigger drive.</p>
              <p v-if="drive.usesLibrary" class="ok" role="status" data-test="setup-drive-used">The server reads photos from the drive.</p>
              <p v-else>The server doesn’t read photos from the drive yet. Photos you have somewhere else are still read too.</p>
            </template>
            <template v-else>
              <p data-test="setup-nodrive">No external drive is set up, so photos are kept on this server’s own disk{{ drive.free ? ` (${gb(drive.free)} free)` : '' }}.</p>
              <p v-if="drive.drive.ownLow" class="bad" role="alert">Space is low. Add a drive, or free up space.</p>
              <details class="more"><summary data-test="setup-drive-steps">Use a USB flash drive or hard drive</summary><DriveSteps /></details>
            </template>
            <p v-if="drive.drive.keepNote" class="bad">{{ drive.drive.keepNote }}</p>
            <button v-if="drive.drive.keepNote && drive.drive.keepHowto" class="quiet" type="button" @click="router.push(`/howto/${drive.drive.keepHowto}`)">How to keep your photos when you update</button>
            <p class="hint">Copying from SD cards and over your home network can be turned on later, in Settings › Photos & storage.</p>
          </template>
          <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
          <div v-if="drive !== null" class="btns">
            <UiButton v-if="drive && drive.drive.present && !drive.usesLibrary" title="Read photos from the drive" :loading="busy === 'drive'" data-test="setup-drive-use" @click="useDrive" />
            <UiButton :title="drive && !drive.drive.present ? 'Skip for now' : 'Continue'" :kind="drive && drive.drive.present && !drive.usesLibrary ? 'secondary' : 'primary'" :disabled="busy === 'drive'" data-test="setup-next" @click="next" />
            <UiButton title="Back" kind="ghost" :disabled="busy === 'drive'" data-test="setup-back" @click="back" />
          </div>
        </template>

        <!-- 4 -->
        <template v-else-if="step === 'photos'">
          <template v-if="!found">
            <h1>Your photos</h1>
            <p role="status">Looking for photos…</p>
          </template>
          <template v-else-if="found.ok && found.photos">
            <h1>Are these your cameras?</h1>
            <p data-test="setup-found">The server found {{ found.photos.toLocaleString('en-US') }} {{ found.photos === 1 ? 'photo' : 'photos' }}. Each folder is one camera:</p>
            <ul class="cams">
              <li v-for="c in found.cameras" :key="c.name"><span>{{ c.name }}</span><b>{{ c.photos.toLocaleString('en-US') }}</b></li>
            </ul>
            <p class="hint">You can name the cameras later. The server only reads your photos: it never changes or deletes them.</p>
            <div class="btns">
              <UiButton title="Looks right" data-test="setup-next" @click="next" />
              <UiButton title="Back" kind="ghost" data-test="setup-back" @click="back" />
            </div>
          </template>
          <template v-else>
            <h1>How will you add your photos?</h1>
            <p v-if="info?.local">Pick one. When setup is done, the screen for it opens. You can use more than one later.</p>
            <p v-else class="bad" data-test="setup-nophotos">The server couldn’t list any photos where it’s set to read them{{ found.error ? `: ${found.error}` : '.' }} Pick how you’ll add them, or fix it later in Settings › Photos & storage.</p>
            <div class="choices">
              <button v-for="w in WAYS" :key="w.key" type="button" class="choice" :class="{ on: way === w.key }" :data-test="`setup-way-${w.key}`" @click="pickWay(w.key)"><b>{{ w.title }}</b><span>{{ w.body }}</span></button>
            </div>
            <div class="btns">
              <UiButton title="Decide later" kind="secondary" data-test="setup-next" @click="pickWay('')" />
              <UiButton title="Back" kind="ghost" data-test="setup-back" @click="back" />
            </div>
          </template>
        </template>

        <!-- 5 -->
        <template v-else-if="step === 'animals'">
          <h1>Which animals live where your cameras are?</h1>
          <p v-if="!animals" role="status">Loading…</p>
          <p v-else-if="!animals.length">You can choose them later, in Settings › Animals.</p>
          <template v-else>
            <p>Uncheck the ones that don’t live there, so a raccoon at night can’t turn into a bear. Not sure? Leave it checked.</p>
            <label v-for="a in animals" :key="a.key" class="animal"><input v-model="a.on" type="checkbox" :data-test="`setup-animal-${a.key}`" /><span>{{ a.name }}<small v-if="a.hint">{{ a.hint }}</small></span></label>
          </template>
          <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
          <div class="btns">
            <UiButton title="Continue" :loading="busy === 'save'" data-test="setup-next" @click="saveAnimals" />
            <UiButton title="Back" kind="ghost" data-test="setup-back" @click="back" />
          </div>
        </template>

        <!-- 6 -->
        <template v-else-if="step === 'models'">
          <h1>Find the animals in your photos?</h1>
          <template v-if="models && model">
            <p data-test="setup-models">{{ model.body }}</p>
            <template v-if="models.job.state === 'running'">
              <div class="bar" role="progressbar" :aria-valuenow="percent(models)" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: `${percent(models)}%` }" /></div>
              <p class="hint" role="status" data-test="setup-models-going">Downloading: {{ percent(models) }}%. It keeps going while you finish setup.</p>
            </template>
            <p v-else-if="models.job.error" class="bad">{{ models.job.error }}</p>
          </template>
          <p v-else>You can turn this on later, in Settings › Advanced › Detection models.</p>
          <p v-if="problem" class="bad" role="alert" data-test="setup-problem">{{ problem }}</p>
          <div class="btns">
            <UiButton v-if="model?.button" :title="model.button" :loading="busy === 'models'" data-test="setup-download" @click="download" />
            <UiButton :title="model?.button ? 'Do it later' : 'Continue'" :kind="model?.button ? 'secondary' : 'primary'" data-test="setup-next" @click="next" />
            <UiButton title="Back" kind="ghost" data-test="setup-back" @click="back" />
          </div>
        </template>

        <!-- 7 -->
        <template v-else-if="step === 'key'">
          <h1>You’re all set</h1>
          <p>Your server is ready, and this browser is signed in.</p>
          <SetupPairing :address="info?.address ?? ''" @address="go('phone')" />
          <h2>Save your key</h2>
          <p>The admin access key signs in other browsers and the app. Keep it somewhere safe, like a password manager, and share it with no one.</p>
          <template v-if="key">
            <p class="keybox" data-test="setup-key">{{ shown ? key : '••••••••••••••••' }}</p>
            <div class="btns first">
              <UiButton title="Save it as a file" data-test="setup-key-file" @click="keyFile" />
              <UiButton v-if="canPrint" title="Print it" kind="secondary" data-test="setup-key-print" @click="print" />
              <UiButton title="Copy" kind="secondary" data-test="setup-key-copy" @click="copyKey" />
              <UiButton :title="shown ? 'Hide' : 'Show'" kind="ghost" data-test="setup-key-show" @click="shown = !shown" />
            </div>
            <p v-if="copied" class="hint" role="status">{{ copied }}</p>
            <label class="animal"><input v-model="saved" type="checkbox" data-test="setup-key-saved" /><span>I saved my key somewhere safe</span></label>
          </template>
          <p v-else-if="keyNote" class="hint" data-test="setup-key-note">{{ keyNote }}</p>
          <p v-if="rut" class="rut" data-test="setup-rut"><span><b>Rut peak.</b> {{ rut.date ? `${rut.label}. Change it` : 'Set yours' }} in Settings › Cameras &amp; properties. Check your state’s regulations.</span><b v-if="rut.date" class="num">{{ rut.date }}</b></p>
          <p class="hint">To connect another phone later: Settings › Connect your phone. Forecasts are a guide, not a promise, and not legal advice: check your state’s regulations on seasons, legal shooting hours, baiting and trail cameras.</p>
          <div class="btns">
            <UiButton title="Open my forecast" :disabled="!!key && !saved" :loading="busy === 'finish'" data-test="setup-finish" @click="finish" />
            <UiButton title="Back" kind="ghost" data-test="setup-back" @click="back" />
          </div>
          <p v-if="key && !saved" class="hint">Save your key first: save the file, print it, or check the box.</p>
        </template>
      </main>
    </ion-content>
  </ion-page>
</template>

<style scoped>
.setup {
  max-width: 520px;
  margin: 0 auto;
  padding: 20px 20px 48px;
  font-size: 15px;
  color: var(--ch-ink);
}
.brand {
  margin: 0;
  font-weight: 700;
  color: var(--ch-brand-ink);
}
.count {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
h1 {
  margin: 14px 0 10px;
  font-size: 22px;
  line-height: 1.25;
}
h2 {
  margin: 0 0 8px;
  font-size: 17px;
}
.more summary {
  padding: 8px 0;
  color: var(--ch-brand-ink);
  font-weight: 600;
  cursor: pointer;
}
p {
  margin: 0 0 12px;
}
.q {
  display: block;
  margin: 14px 0 4px;
  font-weight: 600;
  font-size: 13px;
}
.code {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.hint {
  margin-top: 8px;
  font-size: 13px;
  color: var(--ch-sub);
}
.ok {
  color: var(--ch-brand-ink);
}
.bad {
  color: var(--ch-danger);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 18px;
}
.btns.first {
  margin-top: 4px;
}
.quiet {
  display: block;
  margin-top: 18px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ch-brand-ink);
  font: inherit;
  font-size: 14px;
  text-align: left;
  text-decoration: underline;
  cursor: pointer;
}
.quiet.inline {
  display: inline;
  margin: 0;
  flex: none;
}
.pick {
  width: 100%;
  padding: 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.choices {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 4px 0 12px;
}
.choice {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 14px;
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.choice span {
  font-size: 13px;
  color: var(--ch-sub);
}
.choice.on {
  border-color: var(--ch-brand-ink);
  box-shadow: inset 0 0 0 1px var(--ch-brand-ink);
}
.where {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.where span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.cams {
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card);
}
.cams li {
  display: flex;
  gap: 12px;
  padding: 9px 14px;
}
.cams li + li {
  border-top: 1px solid var(--ch-line);
}
.cams span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.animal {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 7px 0;
}
.animal input {
  flex: none;
  margin-top: 3px;
}
.animal small {
  display: block;
  font-size: 12px;
  color: var(--ch-sub);
}
.bar {
  height: 8px;
  border-radius: 4px;
  background: var(--ch-control);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--ch-brand);
}
.keybox {
  padding: 10px 12px;
  border: 1px solid var(--ch-line);
  border-radius: 8px;
  background: var(--ch-card);
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 13px;
  overflow-wrap: anywhere;
  user-select: all;
}
.rut {
  display: flex;
  gap: 12px;
  align-items: baseline;
  margin-top: 14px;
}
.rut span {
  flex: 1;
}
.num {
  flex: none;
  font-size: 17px;
}
</style>

<!-- Print it: only the sheet with the key goes on paper, and the sheet is never seen on the screen -->
<style>
@media screen {
  #keyprint {
    display: none;
  }
}
@media print {
  body.printkey > *:not(#keyprint) {
    display: none !important;
  }
  body.printkey #keyprint {
    color: #000;
    background: #fff;
    font: 14pt system-ui, sans-serif;
  }
  #keyprint .k {
    padding: 10px;
    border: 1px solid #000;
    font: 600 15pt ui-monospace, Menlo, Consolas, monospace;
    word-break: break-all;
  }
}
</style>
