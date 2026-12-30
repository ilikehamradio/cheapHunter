<script setup lang="ts">
/**
 * Share with someone (admin access key only): make a read-only share key for another person, show it once (QR code,
 * Copy, the phone's Share sheet), and list, edit, remake (a lost key), revoke, restore and delete keys. The key itself is never saved on this phone and
 * can't be shown again: the server keeps only a hash of it. Nothing is sent to anyone automatically.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import ShareKeyForm, { type ShareForm } from '../components/ShareKeyForm.vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiCols from '../components/ui/UiCols.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, showAlert, toast } from '../composables/dialogs';
import { useUnsaved } from '../composables/unsaved';
import {
  type PhotosAccepted, type PhotosNote,
  createShareKey, dayOnly, deleteShareKey, describeShareKey, explainError, forecastServer, getProperties, isHosted, listShareKeys, loadPairing, PairingError, qrImageSrc,
  restoreShareKey, revokeShareKey, rotateShareKey,
  shareMessage, sharePairing, thisDevice, updateShareKey, type NewShareKey, type ServerProperty, type ShareKey, type ShareKeyDraft, type ShareTiers, PRIVILEGED_NOTED,
} from '../lib/forecastServer';
import { copyText, shareText } from '../lib/platform/share';
import { HttpError } from '../lib/platform/http';

const pairing = computed(() => forecastServer.pairing);
const admin = computed(() => pairing.value?.role === 'admin');

// a new key: Best times to hunt only, all places; never photos
const blank = (): ShareForm => ({ label: '', forecast: true, activity: false, photos: false, photosAck: false, places: 'all', properties: [], cameras: [], relation: '', tier: 'standard', items: [], itemsAck: false });
const form = ref<ShareForm>(blank());
const keys = ref<ShareKey[] | null>(null);
const notice = ref<string | undefined>();
/** How photos turn on with this server, its short note, and its one acceptance (listShareKeys). */
const photos = ref<{ mode: 'plain' | 'note' | 'web'; note: PhotosNote | null; accepted: PhotosAccepted | null }>({ mode: 'web', note: null, accepted: null });
/** The kinds of key this server has (Standard, Privileged); null: Standard only, and nothing to choose. */
const tiers = ref<ShareTiers | null>(null);
/** Make or Save was pressed with a Privileged key's property not picked. */
const placeMissing = ref(false);
/** Make or Save was pressed with photos checked and the note's box not: the form says so by the box. */
const ackMissing = ref(false);
const properties = ref<ServerProperty[] | null>(null);
/** Asking for the property list failed (no signal, server off): "can't load", not "doesn't list". */
const propertiesFailed = ref(false);
const loadError = ref<string | null>(null);
const busy = ref<'make' | 'save' | 'revoke' | 'rotate' | 'restore' | 'delete' | null>(null);
/** The key just made: on screen until Done or leaving this screen, never saved. */
const created = ref<NewShareKey | null>(null);
/** "Key made for …": says plainly that it worked, and for whom. */
const createdHeading = ref('');
const editing = ref<number | null>(null);
const editForm = ref<ShareForm>(blank());

// Which places?: "all", one whole property ("p<id>"), or "pick" (the properties and cameras checked)
const toDraft = (f: ShareForm): ShareKeyDraft => {
  const one = /^p(\d+)$/.exec(f.places);
  const priv = !!tiers.value && f.tier === 'privileged';
  return {
    label: f.label,
    // photos only with the season log (they're the photos of its visits)
    scopes: priv ? f.items : [f.forecast ? 'forecast' : '', f.activity ? 'activity' : '', f.photos && f.activity ? 'photos' : ''].filter(Boolean),
    properties: f.places === 'all' ? null : one ? [+one[1]] : f.properties,
    cameras: f.places === 'all' ? null : one ? [] : f.cameras,
    // the note's box, checked: sent with the key, and the server keeps it once for itself
    ...(tiers.value ? { tier: f.tier, relation: f.relation } : {}),
    ...(priv && f.itemsAck && needsNote(f) ? { privileged_ack: { accept: true as const, version: tiers.value!.note.version } } : {}),
    ...(!priv && f.photos && f.photosAck && photos.value.mode === 'note' && photos.value.note
      ? { photos_ack: { accept: true as const, version: photos.value.note.version } }
      : {}),
  };
};
/** What's checked on a Privileged key waits for the owner's acceptance of its note, which the server doesn't have yet. */
const needsNote = (f: ShareForm) => !!tiers.value && !tiers.value.accepted && f.tier === 'privileged' && f.items.some((x) => PRIVILEGED_NOTED.includes(x));
const fromKey = (k: ShareKey): ShareForm => {
  const ps = k.properties ?? [], cs = k.cameras ?? [];
  const places = k.properties === null && k.cameras === null ? 'all' : ps.length === 1 && !cs.length && (properties.value?.length ?? 0) > 1 ? `p${ps[0]}` : 'pick';
  return { label: k.label, forecast: k.scopes.includes('forecast'), activity: k.scopes.includes('activity'), photos: k.scopes.includes('photos'), photosAck: false, places, properties: ps, cameras: cs,
    relation: k.relation ?? '', tier: k.tier ?? 'standard', items: k.tier === 'privileged' ? k.scopes : [], itemsAck: false };
};

async function load() {
  loadError.value = null;
  try {
    propertiesFailed.value = false;
    const [list, props] = await Promise.all([
      listShareKeys(),
      getProperties().catch(() => {
        propertiesFailed.value = true;
        return null;
      }),
    ]);
    keys.value = list.keys;
    notice.value = list.activity_notice;
    tiers.value = list.tiers;
    photos.value = { mode: list.photos, note: list.photosNote, accepted: list.photosAccepted };
    properties.value = props;
  } catch (e) {
    loadError.value = explainError(e);
  }
}

onMounted(async () => {
  if (!forecastServer.loaded) await loadPairing();
  if (admin.value) await load();
});
// the app keeps this screen while another server or key is paired: forget the old server's keys (and a key just made
// there) and ask the new one
watch(
  () => `${pairing.value?.url ?? ''} ${pairing.value?.role ?? ''}`,
  (now, before) => {
    if (now === before) return;
    created.value = null;
    createdHeading.value = '';
    keys.value = null;
    properties.value = null;
    propertiesFailed.value = false;
    notice.value = undefined;
    photos.value = { mode: 'web', note: null, accepted: null };
    tiers.value = null;
    placeMissing.value = false;
    ackMissing.value = false;
    loadError.value = null;
    editing.value = null;
    form.value = blank();
    if (admin.value) void load();
  },
);
// a new key takes the long form's place, or comes above the list: shown from its top, with its QR code and "shown only now"
const once = ref<HTMLElement | null>(null);
watch(created, (k) => k && once.value?.scrollIntoView?.({ block: 'start' }), { flush: 'post' });
// the key is gone for good once you leave: nothing keeps it
onUnmounted(() => (created.value = null));

const problem = (e: unknown) => (e instanceof PairingError ? e.message : explainError(e));

/** Photos checked before the server has the note's acceptance, and its box not checked: point at the box, save nothing. */
function needsAck(f: ShareForm, idPrefix: string): boolean {
  placeMissing.value = !f.places;
  const priv = !!tiers.value && f.tier === 'privileged';
  ackMissing.value = priv ? needsNote(f) && !f.itemsAck : f.photos && f.activity && photos.value.mode === 'note' && !!photos.value.note && !f.photosAck;
  if (placeMissing.value) document.getElementById(`${idPrefix}-places`)?.focus();
  else if (ackMissing.value) document.getElementById(`${idPrefix}-photos-ack`)?.focus();
  return ackMissing.value || placeMissing.value;
}
/** A 422 about photos or a Privileged key (the note changed, or the acceptance is gone): ask the server again, so the new note shows. */
async function photosRefused(e: unknown) {
  if (e instanceof HttpError && e.status === 422 && /photo|note|privileged/i.test(e.detail ?? '')) await load();
}

async function make() {
  if (needsAck(form.value, 'new')) return;
  busy.value = 'make';
  try {
    created.value = await createShareKey(toDraft(form.value));
    createdHeading.value = `Key made for ${created.value.label}`;
    form.value = blank();
    ackMissing.value = false;
    await load();
  } catch (e) {
    await showAlert("Couldn't make the key", problem(e));
    await photosRefused(e);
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

/** Only the pairing data (JSON), without the steps Share sends: ready to paste where a key goes. */
async function copyIt() {
  if (!shown.value) return;
  await copyText(JSON.stringify(shown.value));
  await toast('Copied');
}

async function done() {
  if (await confirmDialog('Done with this key?', "It won't be shown again. If they didn't get it, revoke it and make a new one.", 'Done')) created.value = null;
}

// what was typed or checked and not sent: a new key's form, and a key's changes
const same = (a: ShareForm, b: ShareForm) => JSON.stringify(a) === JSON.stringify(b);
let editWas = blank();
useUnsaved(() => !same(form.value, blank()), () => (form.value = blank()));
const mayDropEdit = useUnsaved(() => editing.value !== null && !same(editForm.value, editWas), () => (editing.value = null));

async function edit(k: ShareKey) {
  const open = editing.value === k.key_id;
  if (busy.value || !(await mayDropEdit())) return;
  if (open) return void (editing.value = null);
  editing.value = k.key_id;
  editForm.value = editWas = fromKey(k);
  ackMissing.value = placeMissing.value = false;
}

async function save(k: ShareKey) {
  if (needsAck(editForm.value, `k${k.key_id}`)) return;
  busy.value = 'save';
  try {
    await updateShareKey(k.key_id, toDraft(editForm.value));
    editing.value = null;
    await toast('Saved. It applies right away.');
    await load();
  } catch (e) {
    await showAlert("Couldn't save", problem(e));
    await photosRefused(e);
  } finally {
    busy.value = null;
  }
}

async function revoke(k: ShareKey) {
  if (
    !(await confirmDialog(
      `Revoke the key for ${k.label}?`,
      "It stops working right away: their app can't read anything from your server anymore. You can restore or delete it afterward.",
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

async function rotate(k: ShareKey) {
  if (
    !(await confirmDialog(
      `Make a new key for ${k.label}?`,
      "For a lost key. The key they have now stops working at once; then send them the new one. It keeps the same name and access.",
      'Make new key',
      true,
    ))
  )
    return;
  busy.value = 'rotate';
  try {
    created.value = await rotateShareKey(k.key_id);
    createdHeading.value = `New key made for ${created.value.label}: the old one no longer works`;
    editing.value = null;
    await load();
  } catch (e) {
    await showAlert("Couldn't make a new key", problem(e));
  } finally {
    busy.value = null;
  }
}

async function restore(k: ShareKey) {
  if (!(await confirmDialog(`Restore the key for ${k.label}?`, 'The key they already have works again right away.', 'Restore'))) return;
  busy.value = 'restore';
  try {
    await restoreShareKey(k.key_id);
    editing.value = null;
    await toast('Restored');
    await load();
  } catch (e) {
    await showAlert("Couldn't restore", problem(e));
  } finally {
    busy.value = null;
  }
}

async function remove(k: ShareKey) {
  if (!(await confirmDialog(`Delete the key for ${k.label}?`, "It's already revoked; this removes it from the list for good.", 'Delete', true))) return;
  busy.value = 'delete';
  try {
    await deleteShareKey(k.key_id);
    editing.value = null;
    await toast('Deleted');
    await load();
  } catch (e) {
    await showAlert("Couldn't delete", problem(e));
  } finally {
    busy.value = null;
  }
}

/** The server's warning about a plain-http public address, in plain words. */
const httpWarning = (w: string) =>
  /internet/i.test(w)
    ? "Your server's public address uses plain http: over the internet, anyone along the way could read this key. Set up https on the server before sharing it."
    : "Your server's address uses plain http, which isn't encrypted. That's OK on your home network; set up https on the server before sharing beyond it.";

const scopeWords = computed(() => describeShareKey({ tier: created.value?.tier, scopes: created.value?.scopes ?? [], properties: created.value?.properties ?? null, cameras: created.value?.cameras ?? null }, properties.value));
const keySub = (k: ShareKey) =>
  `${k.relation ? `${k.relation}\n` : ''}${k.revoked_at ? 'Revoked · ' : ''}${tiers.value ? `${k.tier === 'privileged' ? 'Privileged' : 'Standard'} · ` : ''}${describeShareKey(k, properties.value)}\nMade ${dayOnly(k.created_at)} · ${k.last_used_at ? `last used ${dayOnly(k.last_used_at).toLowerCase()}` : 'not used yet'}`;
</script>

<template>
  <AppPage title="Share with someone">
    <template v-if="!pairing || !admin">
      <p v-if="isHosted()" class="pad t" data-test="share-not-owner">
        Only the server's owner can share it. Are you the owner? Sign out on this browser (Settings), then sign in with the admin access key to make share keys here.
      </p>
      <p v-else class="pad t" data-test="share-not-owner">
        Only the server's admin can share it. Pair {{ thisDevice() }} with the admin access key (on the server's web page: Settings › Sharing & access) to make
        share keys here. Someone sent you a key? Go back and pair with it.
      </p>
    </template>

    <template v-else>
      <p v-if="!created" class="pad t">
        Give a hunting buddy read-only access: they see only what you check, never your settings, and no photos unless you turn them on.
        <template v-if="tiers">Hunting on someone's land? Its owner can have a Privileged key, to look at more.</template> You can change it or revoke it any time.
      </p>

      <UiCols>
        <UiSection v-if="created && shown" title="Send this key">
          <div ref="once" class="pad once">
            <h3 class="made">{{ createdHeading }}</h3>
            <p class="warn" role="alert">
              <b>This key is shown only now.</b> Once you tap Done or leave this screen, it can't be shown again. Anyone who has it can read what you checked
              ({{ scopeWords }}), so send it only to {{ created.label }}.
            </p>
            <img v-if="qr" class="qr" :src="qr" alt="QR code with the share key" />
            <p v-else class="muted small">
              No QR code: the server's public address isn't set (on its web page: Settings › Sharing & access). Use Share or Copy instead; both
              use the address {{ thisDevice() }} reaches the server at.
            </p>
            <p v-if="created.pairing_warning" class="muted small">{{ httpWarning(created.pairing_warning) }}</p>
            <p class="muted small">
              Standing together? In their CheapHunter app they tap Forecast, then Scan the code. Far away? Tap Share and pick how to send it (a text, an email): nothing is sent until you
              choose.
            </p>
            <UiButton title="Share…" icon="share-variant" @click="shareIt" />
            <UiButton title="Copy" kind="secondary" icon="content-copy" @click="copyIt" />
            <UiButton title="Done" kind="ghost" icon="check" @click="done" />
          </div>
        </UiSection>

        <UiSection v-if="!created" title="Share with a buddy">
          <div class="pad stack">
            <ShareKeyForm v-model="form" :properties="properties" :properties-failed="propertiesFailed" :notice="notice" id-prefix="new"
              :photos-mode="photos.mode" :photos-note="photos.note" :photos-accepted="photos.accepted" :ack-missing="ackMissing" :tiers="tiers" :place-missing="placeMissing" />
            <UiButton class="big" title="Make a key to send" icon="plus" :loading="busy === 'make'" :disabled="!!busy || !form.label.trim() || (tiers && form.tier === 'privileged' ? !form.items.length : !form.forecast && !form.activity)" @click="make" />
          </div>
        </UiSection>
        <template #more>
          <UiSection title="Your share keys">
            <p v-if="loadError" class="pad t bad">{{ loadError }}</p>
            <p v-else-if="keys && !keys.length" class="pad t muted">You aren't sharing with anyone yet.</p>
            <template v-for="k in keys ?? []" :key="k.key_id">
              <UiRow
                :icon="k.revoked_at ? 'cancel' : 'shield-account-outline'"
                :label="k.label"
                :sub="keySub(k)"
                :class="['keyrow', { revoked: !!k.revoked_at }]"
                @click="edit(k)"
              />
              <div v-if="editing === k.key_id && k.revoked_at" class="pad stack edit">
                <p class="muted small">Revoked: this key no longer works. Restore it to let the same key work again, or delete it.</p>
                <UiButton title="Restore" icon="history" :loading="busy === 'restore'" :disabled="!!busy" @click="restore(k)" />
                <UiButton title="Delete" kind="danger" icon="trash-can-outline" :loading="busy === 'delete'" :disabled="!!busy" @click="remove(k)" />
              </div>
              <div v-else-if="editing === k.key_id" class="pad stack edit">
                <ShareKeyForm v-model="editForm" :properties="properties" :properties-failed="propertiesFailed" :notice="notice" :id-prefix="`k${k.key_id}`"
                  :photos-mode="photos.mode" :photos-note="photos.note" :photos-accepted="photos.accepted" :ack-missing="ackMissing" :tiers="tiers" :place-missing="placeMissing" />
                <UiButton title="Save changes" icon="content-save-outline" :loading="busy === 'save'" :disabled="!!busy" @click="save(k)" />
                <UiButton title="Make a new key" kind="secondary" icon="key-outline" :loading="busy === 'rotate'" :disabled="!!busy || !!created" @click="rotate(k)" />
                <p class="muted small">Lost the key? Make a new one: same name and access, and the old key stops working at once.</p>
                <UiButton title="Revoke key" kind="danger" icon="cancel" :loading="busy === 'revoke'" :disabled="!!busy" @click="revoke(k)" />
              </div>
            </template>
          </UiSection>
        </template>
      </UiCols>
    </template>

    <p class="muted note">
      A share key is read-only: it can't change settings or make other keys, and it sees photos only if you turned them on for it,
      after a short note about state laws. Forecasts are a guess, not a promise, and shooting hours are approximate:
      check your state's regulations. Some states restrict sharing recent game sightings or trail-camera data during hunting season.
    </p>
  </AppPage>
</template>

<style scoped>
.t {
  margin: 0;
  padding-top: 12px;
  font-size: 14px;
  line-height: 1.43;
}
.bad {
  color: var(--ch-danger);
}
.once {
  scroll-margin-top: 60px;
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
  line-height: 1.43;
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
  line-height: 1.38;
}
.keyrow :deep(.sub) {
  white-space: pre-line;
}
.keyrow.revoked {
  opacity: 0.6;
}
.made {
  margin: 0;
  font-size: 17px;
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
