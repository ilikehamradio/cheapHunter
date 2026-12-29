<script setup lang="ts">
/**
 * Settings › Photos & storage › Add photo storage. One question per step, with Back on every step:
 * what kind of place, how to reach it (the fields the server asks for, a cloud service's own sign-in page, or a
 * pasted share link with its warning), which folder, and what the server found there before anything is used.
 * A cloud sign-in happens on the service's own page, opened by the person: this page only shows the link.
 * Passwords and links are sent once and cleared from the form.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { useUnsaved } from '../../composables/unsaved';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { leftCount } from '../cols';
import { origin } from '../host';
import { choiceGroups, createPhotosClient, formValues, lookedLine, plainHost, specFor, type Choice, type LinkLook, type Listing, type Looked, type Sources } from '../photos';

type Step = 'choose' | 'form' | 'signin' | 'link' | 'relink' | 'folder';
const router = useIonRouter();
const route = useRoute();
const api = createPhotosClient(origin());
const src = ref<Sources | null>(null);
const step = ref<Step>('choose');
const error = ref('');
const problem = ref('');
const busy = ref('');
let open = false;
let localBase = '';

const why = (e: unknown) => (e instanceof HttpError && e.detail ? `${e.detail[0].toUpperCase()}${e.detail.slice(1)}${/[.!?]$/.test(e.detail) ? '' : '.'}` : explainError(e));
const groups = computed(() => (src.value ? choiceGroups(src.value) : []));
/** How many of the groups go under Simple in the left column. */
const half = computed(() => Math.max(0, leftCount([2, ...groups.value.map((g) => g.choices.length)]) - 1));

// ---- changing a saved connection (?change=NAME): the same steps, kept under its name so the photos stay
const change = ref('');
const saved = ref<string[]>([]);
const clear = reactive<Record<string, boolean>>({});
const changing = computed(() => src.value?.remotes.find((r) => r.name === change.value) ?? null);
const title = computed(() => (change.value ? 'Change a connection' : 'Add photo storage'));
const done = () => router.navigate('/settings/photos', 'back', 'replace');
// ---- your own sign-in app (Advanced)
const advanced = ref(false);
const own = reactive({ id: '', secret: '' });

// ---- a connection form (the server's fields)
const provider = ref('');
const typed = reactive<Record<string, string>>({});
const spec = computed(() => src.value?.providers[provider.value] ?? null);
const hostKey = ref<{ host: string; port: number; fingerprint: string; type: string } | null>(null);
const trust = ref(false);
const plainText = ref('');
const plainOk = ref(false);

// ---- a cloud sign-in
const cloud = ref<Choice | null>(null);
const signInUrl = ref('');
const pasted = ref('');

// ---- a share link
const link = ref('');
const linkLook = ref<LinkLook | null>(null);
const linkPassword = ref('');
const accepted = ref(false);

// ---- the folder
const remote = ref('');
const listing = ref<Listing | null>(null);
const looked = ref<Looked | null>(null);
const keepResults = ref(true);

// ---- typed here and not connected yet: the form's fields as they were first shown, a link, a sign-in app
let typedWas = '{}';
const mayDrop = useUnsaved(
  () =>
    step.value === 'form'
      ? JSON.stringify(typed) !== typedWas || Object.values(clear).some(Boolean)
      : step.value === 'link' || step.value === 'relink'
        ? !!(link.value.trim() || linkPassword.value)
        : step.value === 'signin' && !!(own.id.trim() || own.secret || pasted.value.trim()),
  () => reset(),
);

function reset() {
  typedWas = '{}';
  for (const k of Object.keys(typed)) delete typed[k];
  for (const k of Object.keys(clear)) delete clear[k];
  saved.value = [];
  advanced.value = false;
  own.id = '';
  own.secret = '';
  hostKey.value = null;
  trust.value = false;
  plainText.value = '';
  plainOk.value = false;
  signInUrl.value = '';
  pasted.value = '';
  link.value = '';
  linkLook.value = null;
  linkPassword.value = '';
  accepted.value = false;
  listing.value = null;
  looked.value = null;
  problem.value = '';
}
onIonViewWillEnter(async () => {
  open = true;
  reset();
  change.value = '';
  step.value = 'choose';
  try {
    src.value = await api.sources();
    error.value = '';
    const ch = typeof route.query.change === 'string' ? route.query.change : '';
    if (ch) return void (await openChange(ch));
    const c = typeof route.query.connection === 'string' ? route.query.connection : '';
    if (c && src.value.remotes.some((r) => r.name === c)) await openFolder(c, '');
  } catch (e) {
    error.value = explainError(e);
  }
});
onIonViewDidLeave(() => {
  open = false;
  reset();
});

/** Change on a connection: the form it was made with, a new sign-in that replaces the old one, or the share link's own step. */
async function openChange(name: string) {
  const r = src.value?.remotes.find((x) => x.name === name);
  if (!r || r.kind === 'other') return void (error.value = 'That connection can’t be changed here. Remove it and add it again.');
  change.value = name;
  if (r.kind === 'link') return void (step.value = 'relink');
  if (r.kind === 'oauth') {
    cloud.value = src.value?.choices.find((c) => c.kind === 'oauth' && c.key === r.provider) ?? { key: r.provider, kind: 'oauth', label: r.label, blurb: '', group: '' };
    if (!cloud.value.key) return void ((change.value = ''), (error.value = 'That connection can’t be changed here. Remove it and add it again.'));
    return void (step.value = 'signin');
  }
  const f = await api.editForm(name);
  const p = f && src.value?.providers[f.provider];
  if (!f || !p) return void ((change.value = ''), (error.value = 'That connection can’t be changed here. Remove it and add it again.'));
  provider.value = f.provider;
  for (const x of p.fields) typed[x.name] = x.secret ? '' : (f.values[x.name] ?? '');
  saved.value = f.saved;
  savedServer = serverOf();
  typedWas = JSON.stringify(typed);
  step.value = 'form';
  void checkPlain();
}
/** SFTP: the same server and port as saved keeps the key it trusts; another one is confirmed again. */
let savedServer = '';
const serverOf = () => `${(typed.host ?? '').trim()}:${(typed.port ?? '').trim() || '22'}`;

async function back() {
  if (change.value) return step.value === 'folder' && looked.value ? void (looked.value = null) : router.back();
  if (step.value === 'choose') return router.back();
  if (step.value === 'folder' && looked.value) return void (looked.value = null);
  if (!(await mayDrop())) return;
  reset();
  step.value = 'choose';
}
function pick(c: Choice) {
  reset();
  if (c.kind === 'here') return router.back(); // a drive, the SFTP inbox and SD cards are on the Photos screen itself
  if (c.kind === 'oauth') {
    cloud.value = c;
    step.value = 'signin';
    return;
  }
  provider.value = c.key;
  for (const f of src.value?.providers[c.key]?.fields ?? []) typed[f.name] = f.value;
  typedWas = JSON.stringify(typed);
  step.value = 'form';
}

async function checkPlain() {
  const p = spec.value;
  if (!p?.plain) return;
  const h = plainHost(typed);
  if (h === null) return void ((plainText.value = ''), (plainOk.value = false));
  try {
    plainText.value = (await api.plainWarning(p.plain, h)) || 'This address is not encrypted: anyone on the way can read what is sent, the password included.';
  } catch {
    plainText.value = 'This address is not encrypted: anyone on the way can read what is sent, the password included.';
  }
}
async function connect() {
  const p = spec.value;
  if (!p || busy.value) return;
  const v = formValues(p, typed, saved.value);
  if ('problem' in v) return void (problem.value = v.problem);
  await checkPlain();
  if (plainText.value && !plainOk.value) return void (problem.value = 'Read the warning above and turn on “Send it unencrypted”, or use an https:// address.');
  problem.value = '';
  busy.value = 'connect';
  try {
    if (p.hostkey && !hostKey.value && !(change.value && serverOf() === savedServer)) {
      hostKey.value = await api.hostKey(String(v.fields.host ?? ''), String(v.fields.port ?? ''));
      trust.value = false;
      return;
    }
    if (p.hostkey && hostKey.value && !trust.value) return void (problem.value = 'Compare the key above with your server’s, then turn on “It matches”.');
    const fields = { ...v.fields, ...(p.plain ? { plain_ok: plainOk.value } : {}), ...(hostKey.value ? { host_key_fingerprint: hostKey.value.fingerprint } : {}) };
    if (change.value) {
      await api.saveConnection(change.value, provider.value, fields, p.fields.filter((f) => f.secret && clear[f.name]).map((f) => f.name));
      reset(); // saved: nothing left to ask about
      return done();
    }
    const r = await api.connect(provider.value, fields);
    for (const f of p.fields) if (f.secret) typed[f.name] = '';
    await openFolder(r.name, r.start);
  } catch (e) {
    for (const f of spec.value?.fields ?? []) if (change.value && f.secret) typed[f.name] = '';
    problem.value = change.value ? `Not changed: the saved settings are kept. ${why(e)}` : `Couldn’t connect. ${why(e)}`;
  } finally {
    busy.value = '';
  }
}

async function startSignIn() {
  if (!cloud.value || busy.value) return;
  busy.value = 'signin';
  problem.value = '';
  try {
    if (advanced.value && !own.id.trim() && own.secret) throw new HttpError(400, 'Type your app’s client ID too, or clear the secret.');
    const url = await api.signInStart(cloud.value.key, advanced.value ? { id: own.id, secret: own.secret } : undefined, change.value);
    own.secret = '';
    if (!/^https:\/\//i.test(url)) throw new Error('The server didn’t give a sign-in address. Try again in a minute.');
    signInUrl.value = url;
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
async function finishSignIn() {
  if (busy.value) return;
  if (!pasted.value.trim()) return void (problem.value = 'Paste the address the sign-in page ended on.');
  busy.value = 'finish';
  problem.value = '';
  try {
    const r = await api.signInFinish(pasted.value.trim());
    pasted.value = own.id = own.secret = '';
    signInUrl.value = '';
    if (r.changed || change.value) return done();
    await openFolder(r.name, '');
  } catch (e) {
    problem.value = `Not signed in. ${why(e)}`;
  } finally {
    busy.value = '';
  }
}
async function cancelSignIn() {
  try {
    await api.signInCancel();
  } catch {
    // nothing was waiting
  }
  pasted.value = own.id = own.secret = ''; // canceled on purpose: not asked about again
  void back();
}

async function checkLink() {
  if (busy.value) return;
  if (!link.value.trim()) return void (problem.value = 'Paste the link first.');
  busy.value = 'check';
  problem.value = '';
  linkLook.value = null;
  accepted.value = false;
  try {
    linkLook.value = await api.linkCheck(link.value.trim());
    plainText.value = linkLook.value.plain ? await api.plainWarning('http', linkLook.value.host).catch(() => 'This link is not encrypted: anyone on the way can read what is sent.') : '';
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
async function addLink() {
  const d = src.value?.disclaimer;
  if (!d || !linkLook.value?.ok || busy.value) return;
  if (!accepted.value) return void (problem.value = 'Read the warning and turn on the switch under it first.');
  if (plainText.value && !plainOk.value) return void (problem.value = 'Turn on “Send it unencrypted”, or use an https:// link.');
  busy.value = 'link';
  problem.value = '';
  try {
    const r = await api.linkAdd(link.value.trim(), linkPassword.value, d.version, plainOk.value);
    link.value = '';
    linkPassword.value = '';
    await openFolder(r.name, r.start);
  } catch (e) {
    problem.value = `Couldn’t connect. ${why(e)}`;
  } finally {
    busy.value = '';
  }
}

/** A saved share link: a new link (its warning read again) or only its password. The server tests it before keeping it. */
const newLink = computed(() => link.value.trim() !== '');
async function saveLink() {
  const d = src.value?.disclaimer;
  if (busy.value || !change.value) return;
  if (!newLink.value && !linkPassword.value) return void (problem.value = 'Paste a new link or type its password first.');
  if (newLink.value && (!d || !accepted.value)) return void (problem.value = 'Read the warning and check the box under it first.');
  if (newLink.value && /^http:\/\//i.test(link.value.trim()) && !plainOk.value) return void (problem.value = 'Check “Send it unencrypted”, or use an https:// link.');
  busy.value = 'relink';
  problem.value = '';
  try {
    const r = await api.linkChange(change.value, link.value.trim(), linkPassword.value, d?.version ?? 0, newLink.value && accepted.value, plainOk.value);
    link.value = '';
    linkPassword.value = '';
    if (r.linkChanged) await openFolder(change.value, r.start);
    else done();
  } catch (e) {
    linkPassword.value = '';
    problem.value = `Not changed: the saved link is kept. ${why(e)}`;
  } finally {
    busy.value = '';
  }
}

async function openFolder(name: string, path: string) {
  remote.value = name;
  looked.value = null;
  step.value = 'folder';
  busy.value = `open:${path}`;
  problem.value = '';
  try {
    if (name === 'local' && !localBase) localBase = await api.localBase();
    const l = await api.browse(name, path);
    if (open) listing.value = l;
  } catch (e) {
    problem.value = `Couldn’t list that folder. ${why(e)}`;
  } finally {
    busy.value = '';
  }
}
const parts = computed(() => (listing.value?.path ? listing.value.path.split('/') : []));
const here = computed(() => parts.value[parts.value.length - 1] ?? (remote.value === 'local' ? 'the server’s photo folder' : 'the top folder'));
const sub = (d: string) => (listing.value?.path ? `${listing.value.path}/${d}` : d);
const source = computed(() => specFor(remote.value, listing.value?.path ?? '', localBase));
const already = computed(() => !!src.value?.storages.some((s) => s.spec === source.value));

async function look() {
  if (busy.value) return;
  busy.value = 'look';
  problem.value = '';
  try {
    const t = await api.look(source.value);
    if (!t.ok) return void (problem.value = t.error || 'Couldn’t read that folder.');
    looked.value = t;
    keepResults.value = t.canKeep > 0;
  } catch (e) {
    problem.value = why(e);
  } finally {
    busy.value = '';
  }
}
async function finish(how: 'add' | 'use') {
  if (busy.value) return;
  busy.value = how;
  problem.value = '';
  try {
    if (how === 'add') await api.addStorage(source.value);
    else await api.useSource(source.value, keepResults.value && (looked.value?.canKeep ?? 0) > 0);
    router.navigate('/settings/photos/folders', 'back', 'replace');
  } catch (e) {
    problem.value = `Not saved. ${why(e)}`;
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <AppPage :title="title" :on-back="back">
    <p v-if="error" class="err" role="alert" data-test="add-error">{{ error }}</p>
    <template v-if="src">
      <!-- 1: what kind of place -->
      <template v-if="step === 'choose'">
        <p class="lead">Where are the photos? The server only lists and reads them.</p>
        <UiCols>
          <UiSection title="Simple">
            <UiRow v-if="src.localBase" label="A folder on this server" sub="Photos already copied into the server’s photo folder" icon="folder-outline" data-test="add-local" @click="openFolder('local', '')" />
            <UiRow v-if="src.disclaimer" label="A share link" sub="A link to a shared folder (Nextcloud, ownCloud)" icon="link-variant" data-test="add-link" @click="((step = 'link'), reset())" />
          </UiSection>
          <UiSection v-for="g in groups.slice(0, half)" :key="g.group" :title="g.group">
            <UiRow v-for="c in g.choices" :key="`${c.kind}:${c.key}`" :label="c.label" :sub="c.blurb" :icon="c.kind === 'oauth' ? 'cloud-sync-outline' : c.kind === 'here' ? 'harddisk' : 'server-network'" :data-test="`add-${c.kind}-${c.key}`" @click="pick(c)" />
          </UiSection>
          <template #more>
            <UiSection v-for="g in groups.slice(half)" :key="g.group" :title="g.group">
              <UiRow v-for="c in g.choices" :key="`${c.kind}:${c.key}`" :label="c.label" :sub="c.blurb" :icon="c.kind === 'oauth' ? 'cloud-sync-outline' : c.kind === 'here' ? 'harddisk' : 'server-network'" :data-test="`add-${c.kind}-${c.key}`" @click="pick(c)" />
            </UiSection>
          </template>
        </UiCols>
      </template>

      <UiCols v-else>
        <!-- 2a: your own server: the fields the server asks for -->
        <form v-if="step === 'form' && spec" class="card" data-test="add-form" @submit.prevent="connect">
          <h2>{{ change ? `Change: ${spec.label}` : spec.label }}</h2>
          <p v-if="change" class="hint first" data-test="change-note">Change what’s different, such as a new password. A saved password or key stays unless you type a new one. The server tests the connection before keeping it; if the test fails, the saved settings stay.</p>
          <p v-else-if="spec.note" class="hint first">{{ spec.note }}</p>
          <template v-for="f in spec.fields" :key="f.name">
            <label v-if="f.kind === 'check'" class="check"><input v-model="typed[f.name]" type="checkbox" true-value="true" false-value="" :data-test="`field-${f.name}`" /> {{ f.label }}</label>
            <label v-else class="q">
              <span class="lab">{{ f.label }}<span v-if="!f.required" class="dim"> (optional)</span></span>
              <select v-if="f.kind === 'select'" v-model="typed[f.name]" class="wide" :data-test="`field-${f.name}`">
                <option v-for="o in f.choices" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <textarea v-else-if="f.kind === 'textarea'" v-model="typed[f.name]" class="ch-input mono" rows="4" spellcheck="false" autocapitalize="off" :placeholder="saved.includes(f.name) ? 'Saved: leave empty to keep it' : f.placeholder" :data-test="`field-${f.name}`" />
              <input v-else v-model="typed[f.name]" class="ch-input" :type="f.kind === 'password' ? 'password' : 'text'" :autocomplete="f.kind === 'password' ? 'new-password' : 'off'" autocapitalize="off" spellcheck="false" :placeholder="saved.includes(f.name) ? 'Saved: leave empty to keep it' : f.placeholder" :data-test="`field-${f.name}`" @input="hostKey = null" />
              <span v-if="f.help" class="hint">{{ f.help }}</span>
            </label>
            <label v-if="f.kind !== 'check' && f.secret && saved.includes(f.name) && !f.required" class="check"><input v-model="clear[f.name]" type="checkbox" :data-test="`clear-${f.name}`" /> Remove the saved {{ f.label.toLowerCase() }}</label>
          </template>
          <div v-if="plainText" class="box bad" data-test="add-plain">
            <p>{{ plainText }}</p>
            <label class="check"><input v-model="plainOk" type="checkbox" data-test="add-plain-ok" /> Send it unencrypted</label>
          </div>
          <div v-if="hostKey" class="box" data-test="add-hostkey">
            <p>The server at <b>{{ hostKey.host }}:{{ hostKey.port }}</b> identifies itself with this {{ hostKey.type }} key:</p>
            <p class="mono fp">{{ hostKey.fingerprint }}</p>
            <p class="hint">Compare it with the fingerprint your server or NAS shows in its SSH settings. If it matches, this server trusts that key from now on and refuses a different one. If it doesn’t match, stop here.</p>
            <label class="check"><input v-model="trust" type="checkbox" data-test="add-trust" /> It matches: trust this server</label>
          </div>
          <p v-if="spec.tip" class="hint">{{ spec.tip }}</p>
          <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
          <div class="btns">
            <UiButton :title="change ? (hostKey ? 'Trust, test and save' : 'Test and save') : hostKey ? 'Trust and connect' : 'Connect'" :loading="busy === 'connect'" data-test="add-connect" />
            <UiButton title="Back" kind="ghost" type="button" @click="back" />
          </div>
        </form>

        <!-- 2b: a cloud service: its own sign-in page, opened by you -->
        <div v-else-if="step === 'signin' && cloud" class="card" data-test="add-signin">
          <h2>{{ change ? `Sign in again: ${cloud.label}` : cloud.label }}</h2>
          <template v-if="!signInUrl">
            <p v-if="change" class="hint first" data-test="change-note">For a new account, a password change or your own app: sign in again. The connection keeps its place, so your photos and results stay; the old sign-in is replaced once the new one works.</p>
            <p>You sign in on {{ cloud.label }}’s own page, so your password never reaches this server. The server asks only to read: it can’t change or delete anything.</p>
            <p v-if="src.revoke[cloud.key]" class="hint">{{ src.revoke[cloud.key] }}</p>
            <div class="adv">
              <UiButton :title="advanced ? 'Use the standard sign-in app' : 'Advanced: use your own sign-in app'" kind="ghost" icon="cog-outline" data-test="signin-advanced" @click="advanced = !advanced" />
              <template v-if="advanced">
                <p class="hint">Only if you made your own app with {{ cloud.label }} (an “OAuth client”, type Desktop app). The steps are in the photo sources guide. Leave this closed to use the standard app.</p>
                <p v-if="cloud.key === 'drive'" class="hint" data-test="signin-drive-note">The standard shared Google sign-in app is being retired during 2026. For a connection that keeps working, use your own app here.</p>
                <label class="q"><span class="lab">Client ID</span><input v-model="own.id" class="ch-input" autocapitalize="off" spellcheck="false" autocomplete="off" maxlength="300" data-test="signin-client-id" /></label>
                <label class="q"><span class="lab">Client secret <span class="dim">(if your app has one)</span></span><input v-model="own.secret" class="ch-input" type="password" autocomplete="new-password" maxlength="300" data-test="signin-client-secret" /><span class="hint">Sent to this server once and kept there, never shown again.</span></label>
              </template>
            </div>
            <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
            <div class="btns">
              <UiButton title="Get the sign-in link" :loading="busy === 'signin'" data-test="signin-start" @click="startSignIn" />
              <UiButton title="Back" kind="ghost" @click="back" />
            </div>
          </template>
          <template v-else>
            <ol class="steps">
              <li>Open the sign-in page and sign in. <a class="linkbtn" :href="signInUrl" target="_blank" rel="noopener noreferrer" data-test="signin-link">Open the {{ cloud.label }} sign-in page</a></li>
              <li>At the end your browser shows a page that can’t be opened (its address starts with http://localhost). That’s expected: copy that whole address.</li>
              <li>Paste it here.</li>
            </ol>
            <input v-model="pasted" class="ch-input" autocapitalize="off" spellcheck="false" autocomplete="off" aria-label="The address the sign-in ended on" placeholder="http://localhost:53682/?state=…" data-test="signin-pasted" />
            <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
            <div class="btns top">
              <UiButton title="Finish" :loading="busy === 'finish'" data-test="signin-finish" @click="finishSignIn" />
              <UiButton title="Cancel the sign-in" kind="ghost" data-test="signin-cancel" @click="cancelSignIn" />
            </div>
          </template>
        </div>

        <!-- 2c: a share link, with its warning -->
        <div v-else-if="step === 'link'" class="card" data-test="add-linkstep">
          <h2>Paste a share link</h2>
          <p class="hint first">A Nextcloud or ownCloud link to a shared folder of your trail-camera photos. Nothing is read until you confirm below.</p>
          <input v-model="link" class="ch-input" autocapitalize="off" spellcheck="false" autocomplete="off" aria-label="Share link" placeholder="https://cloud.example.com/s/…" data-test="link-url" @input="linkLook = null" />
          <template v-if="linkLook && !linkLook.ok">
            <p class="bad" data-test="link-no"><b>{{ linkLook.service ? `${linkLook.service}: ` : '' }}this link can’t be read here.</b> {{ linkLook.message }}</p>
          </template>
          <template v-else-if="linkLook && src.disclaimer">
            <p data-test="link-ok"><b>{{ linkLook.label }}</b> on <b>{{ linkLook.host }}</b>. The server can read it without signing in.</p>
            <label v-if="linkLook.password" class="q"><span class="lab">Link password <span class="dim">(if it has one)</span></span><input v-model="linkPassword" class="ch-input" type="password" autocomplete="new-password" data-test="link-password" /><span class="hint">Kept on this server only, never shown again.</span></label>
            <div v-if="plainText" class="box bad">
              <p>{{ plainText }}</p>
              <label class="check"><input v-model="plainOk" type="checkbox" /> Send it unencrypted</label>
            </div>
            <div class="box bad" data-test="link-warning">
              <h3>{{ src.disclaimer.title }}</h3>
              <ul>
                <li v-for="p in src.disclaimer.points" :key="p">{{ p }}</li>
              </ul>
              <label class="check"><input v-model="accepted" type="checkbox" data-test="link-accept" /> {{ src.disclaimer.accept }}</label>
            </div>
          </template>
          <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
          <div class="btns top">
            <UiButton v-if="linkLook?.ok" title="Connect" :disabled="!accepted" :loading="busy === 'link'" data-test="link-connect" @click="addLink" />
            <UiButton v-else title="Check the link" :loading="busy === 'check'" data-test="link-check" @click="checkLink" />
            <UiButton title="Back" kind="ghost" @click="back" />
          </div>
        </div>

  <!-- a saved share link: a new link or its password -->
        <form v-else-if="step === 'relink' && changing" class="card" data-test="add-relink" @submit.prevent="saveLink">
          <h2>Change the share link</h2>
          <p class="hint first">Paste a new link if the share was made again, or type its password if that changed. The server tests it before keeping it; if the test fails, the saved link stays. “{{ changing.label }}” keeps its place, so your photos and results stay.</p>
          <label class="q"><span class="lab">New link <span class="dim">(leave empty to keep the saved one)</span></span><input v-model="link" class="ch-input" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="https://cloud.example.com/s/…" data-test="relink-url" /></label>
          <label class="q"><span class="lab">Link password <span class="dim">({{ changing.hasPassword ? 'one is saved: leave empty to keep it' : 'none saved' }})</span></span><input v-model="linkPassword" class="ch-input" type="password" autocomplete="new-password" data-test="relink-password" /></label>
          <template v-if="newLink">
            <label v-if="/^http:\/\//i.test(link.trim())" class="check"><input v-model="plainOk" type="checkbox" data-test="relink-plain" /> Send it unencrypted (this link starts with http://, so anyone on the way can read it)</label>
            <div v-if="src.disclaimer" class="box bad" data-test="link-warning">
              <h3>{{ src.disclaimer.title }}</h3>
              <ul>
                <li v-for="p in src.disclaimer.points" :key="p">{{ p }}</li>
              </ul>
              <label class="check"><input v-model="accepted" type="checkbox" data-test="link-accept" /> {{ src.disclaimer.accept }}</label>
            </div>
          </template>
          <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
          <div class="btns top">
            <UiButton title="Test and save" :disabled="newLink && !accepted" :loading="busy === 'relink'" data-test="relink-save" />
            <UiButton title="Back" kind="ghost" type="button" @click="back" />
          </div>
        </form>

              <!-- 3: which folder, then what's in it -->
        <template v-else-if="step === 'folder'">
          <template v-if="!looked">
            <p class="lead">Open folders until you’re in the one that holds a folder per camera, then use it.</p>
            <UiSection :title="`You’re in: ${here}`">
              <UiRow v-if="parts.length" label="Up one folder" icon="chevron-up" data-test="folder-up" @click="openFolder(remote, parts.slice(0, -1).join('/'))" />
              <UiRow v-for="d in listing?.dirs ?? []" :key="d" :label="d" icon="folder-outline" :data-test="`folder-${d}`" @click="openFolder(remote, sub(d))" />
              <p v-if="listing && !listing.dirs.length" class="pad">No folders inside this one.</p>
              <p v-if="!listing && !problem" class="pad" role="status">Listing…</p>
              <div class="acts">
                <p v-if="listing" class="hint flat">{{ listing.photos.toLocaleString('en-US') }} {{ listing.photos === 1 ? 'photo' : 'photos' }} right in this folder.</p>
                <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
                <div class="btns top">
                  <UiButton v-if="listing" :title="`Use this folder`" icon="check" :loading="busy === 'look'" data-test="folder-use" @click="look" />
                  <UiButton title="Back" kind="ghost" @click="back" />
                </div>
                <p v-if="busy === 'look'" class="hint" role="status">Looking at the photos. On a big cloud folder this can take a minute.</p>
              </div>
            </UiSection>
          </template>
          <div v-else class="card" data-test="add-looked">
            <h2>{{ here }}</h2>
            <p data-test="looked-line">{{ lookedLine(looked) }}</p>
            <p class="hint">Each folder inside it is one camera. You can change which camera a folder is on the next screen.</p>
            <p v-if="looked.wrapper" class="hint">Everything here is inside one folder, “{{ looked.wrapper }}”. If that folder holds your camera folders, go back and open it.</p>
            <p v-if="already" class="hint" data-test="looked-already">The server reads this folder already.</p>
            <template v-else>
              <label v-if="looked.canKeep" class="check"><input v-model="keepResults" type="checkbox" data-test="looked-keep" /> If I use it instead: keep the results of the {{ looked.canKeep.toLocaleString('en-US') }} photos the server knows that are here too</label>
              <p v-if="looked.missing" class="hint warn">{{ looked.missing.toLocaleString('en-US') }} photos the server knows aren’t in this folder.</p>
              <p v-if="problem" class="bad" role="alert" data-test="add-problem">{{ problem }}</p>
              <div class="btns top">
                <UiButton title="Read this folder too" :loading="busy === 'add'" data-test="looked-add" @click="finish('add')" />
                <UiButton title="Use it instead of the main one" kind="secondary" :loading="busy === 'use'" data-test="looked-use" @click="finish('use')" />
              </div>
            <p class="hint">“Too” keeps reading your other storage. “Instead” makes this folder the default storage, where uploads go.</p>
            </template>
            <div class="btns top"><UiButton title="Back" kind="ghost" @click="back" /></div>
          </div>
        </template>
      </UiCols>
    </template>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.lead {
  margin: 14px 20px 0;
  font-size: 14px;
  color: var(--ch-sub);
}
.card {
  margin: 14px 16px 0;
  padding: 14px;
  border: 1px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card);
  font-size: 14px;
}
.card h2 {
  margin: 0 0 8px;
  font-size: 17px;
}
.card p {
  margin: 0 0 10px;
}
.adv {
  margin: 4px 0 10px;
}
.q {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 12px 0 0;
}
.lab {
  font-weight: 600;
  font-size: 13px;
}
.dim {
  font-weight: 400;
  color: var(--ch-sub);
}
.hint {
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.first {
  margin-top: 0;
}
.hint.flat {
  margin: 0;
}
.hint.warn {
  color: var(--ch-accent);
}
.wide {
  width: 100%;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.mono {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px;
}
.fp {
  overflow-wrap: anywhere;
  user-select: all;
}
.check {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin: 12px 0 0;
}
.check input {
  margin-top: 3px;
  flex: none;
}
.box {
  margin: 12px 0 0;
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
}
.box.bad {
  border-color: var(--ch-danger);
}
.box h3 {
  margin: 0 0 8px;
  font-size: 15px;
}
.box ul {
  margin: 0;
  padding-left: 18px;
}
.box li + li {
  margin-top: 6px;
}
.box p:last-of-type {
  margin-bottom: 0;
}
.bad {
  color: var(--ch-danger);
}
p.bad {
  margin: 12px 0 0;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}
.btns.top {
  margin-top: 12px;
}
.steps {
  margin: 0 0 12px;
  padding-left: 18px;
}
.steps li + li {
  margin-top: 8px;
}
.linkbtn {
  display: inline-block;
  margin-top: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--ch-brand);
  color: #fff;
  font-weight: 600;
  text-decoration: none;
}
.acts {
  padding: 12px 14px;
}
.pad {
  margin: 0;
  padding: 12px 14px;
  font-size: 14px;
  color: var(--ch-sub);
}
</style>
