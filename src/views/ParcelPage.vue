<script setup lang="ts">
import { onIonViewWillLeave } from '@ionic/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import OfficialRecordButton from '../components/OfficialRecordButton.vue';
import PermissionDocs from '../components/PermissionDocs.vue';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { confirmDialog, toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { getFeature, publicLandInBbox, type FeatureRow } from '../lib/db';
import { formatAcres, formatCoord } from '../lib/geo';
import { allSources } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { isNewJerseyParcel } from '../lib/newJersey';
import { loadParcelLand, PUBLIC_LAND_CHECK, type ParcelLand } from '../lib/parcelLand';
import { CONTACT_NJ_NOTE, CONTACT_STATUSES, CONTACT_STORAGE_NOTE, deleteContact, getContact, saveContact, type ContactRow } from '../lib/markups';
import { copyText, openExternal, shareText } from '../lib/platform/share';
import { ACCESS_LABELS, designationName, LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import { settings } from '../lib/settings';
import { NJ_WITHHELD, type Bbox, type DataSource } from '../lib/sources';

/**
 * A parcel's details: lines, acres, parcel ID and county only, never who owns it. A tax parcel is called
 * "Public land" only when the app's public-land data covers it (lib/parcelLand).
 * "Who owns this?" opens the county's or state's own record in the browser.
 */
const route = useRoute();
const { back, push, toMap } = useNav();
const f = ref<FeatureRow | null>(null);
const src = ref<DataSource | null>(null);
const land = ref<ParcelLand | null>(null);
const status = ref('none');
/** Typed by the user; never filled in from land data. */
const contactName = ref('');
const phone = ref('');
const email = ref('');
const notes = ref('');
const saved = ref(false);
/** On the landowner contacts list (saved once, or has a permission document). */
const tracked = ref(false);
/** The link names land that isn't on this phone (an old link, or the area was removed). */
const missing = ref(false);
/** Land gone from this phone but its contact kept (saved before contacts kept their land, A2): shown, not a dead end. */
const orphan = ref<ContactRow | null>(null);
/** The tracker's boxes as last loaded or saved: anything different is unsaved. */
const form = () => JSON.stringify([status.value, contactName.value.trim(), phone.value, email.value, notes.value]);
const loaded = ref(form());

watch(
  () => route.params.key as string | undefined,
  async (key) => {
    saveIfChanged(); // the screen reused for other land: the last one's typed changes first
    if (!key) return;
    const row = await getFeature(key);
    land.value = null;
    f.value = row;
    missing.value = !row;
    orphan.value = null;
    if (!row) {
      const c = await getContact(key);
      if (route.params.key === key) orphan.value = c ?? null;
      return;
    }
    if (row.kind === 'parcel') void loadParcelLand(row, publicLandInBbox).then((l) => f.value?.key === row.key && (land.value = l));
    src.value = (await allSources()).find((x) => x.id === row.source_id) ?? null;
    const c = await getContact(row.key);
    tracked.value = !!c;
    status.value = c?.status ?? 'none';
    contactName.value = c?.owner ?? '';
    phone.value = c?.phone ?? '';
    email.value = c?.email ?? '';
    notes.value = c?.notes ?? '';
    loaded.value = form();
  },
  { immediate: true },
);

const isPublic = computed(() => f.value?.kind === 'public');
/** Public land only: agency details from PAD-US and similar sources. */
const attrs = computed<Record<string, any>>(() => (isPublic.value && f.value?.attrs ? JSON.parse(f.value.attrs) : {}));
const center = computed<[number, number]>(() => (f.value ? [(f.value.minx + f.value.maxx) / 2, (f.value.miny + f.value.maxy) / 2] : [0, 0]));
/** Set for New Jersey: property lines only, with the reason. */
const withheld = computed(() => (f.value && isNewJerseyParcel(f.value) ? src.value?.withheld ?? NJ_WITHHELD : null));
const parcelId = computed(() => (!isPublic.value && !withheld.value ? f.value?.parcel_no ?? null : null));
const county = computed(() => (!withheld.value ? f.value?.county ?? null : null));

async function save() {
  if (!f.value) return;
  loaded.value = form();
  await saveContact({
    feature_key: f.value.key,
    owner: contactName.value.trim() || null,
    status: status.value,
    phone: phone.value || null,
    email: email.value || null,
    notes: notes.value || null,
  });
  mapBus.bumpData();
  tracked.value = true;
  saved.value = true;
  setTimeout(() => (saved.value = false), 1500);
}
/**
 * A status tap is saved at once (on a parcel you track, or any status but "Not contacted"): no Save tap for a quick
 * update. Typed changes are saved when you leave the screen, so Back never loses them.
 */
async function pickStatus(id: string) {
  status.value = id;
  if (tracked.value || id !== 'none') await save();
}
function saveIfChanged() {
  if (f.value && !missing.value && form() !== loaded.value) void save();
}
onIonViewWillLeave(saveIfChanged);
onBeforeUnmount(saveIfChanged);
async function removeContact() {
  if (!f.value) return;
  const ok = await confirmDialog(
    'Remove from contacts?',
    'Deletes the name, phone, email, notes and permission documents you saved for this parcel.',
    'Remove',
    true,
  );
  if (!ok) return;
  await deleteContact(f.value.key);
  tracked.value = false;
  status.value = 'none';
  contactName.value = phone.value = email.value = notes.value = '';
  loaded.value = form();
  mapBus.bumpData();
  back();
}
/** The kept contact of land no longer on this phone: removed (with its documents), then back to the map. */
async function removeOrphan() {
  const c = orphan.value;
  if (!c) return;
  const ok = await confirmDialog('Remove from contacts?', 'Deletes the name, phone, email, notes and permission documents you saved for this land.', 'Remove', true);
  if (!ok) return;
  await deleteContact(c.feature_key);
  orphan.value = null;
  mapBus.bumpData();
  toMap();
}
async function copy(text: string) {
  await copyText(text);
  await toast('Copied');
}
function showOnMap(o: FeatureRow) {
  mapBus.flyTo({ bbox: [o.minx, o.miny, o.maxx, o.maxy] as Bbox, selectKey: o.key });
  toMap();
}
/** Location, size and parcel ID only. */
async function share() {
  const x = f.value!;
  const lines = [
    [x.acres ? formatAcres(x.acres) : null, county.value].filter(Boolean).join(' · '),
    parcelId.value ? `Parcel ${parcelId.value}` : null,
    formatCoord(center.value[0], center.value[1], 'dd'),
  ];
  await shareText(lines.filter(Boolean).join('\n'), 'Parcel');
}
</script>

<template>
  <AppPage :title="f ? (isPublic ? 'Public Land' : 'Parcel') : 'Property'">
    <template v-if="f">
      <div class="header" :style="{ borderLeftColor: LAND_COLORS[(land?.public ?? f).cls ?? 'other'] ?? '#999' }">
        <div class="kicker">{{ isPublic ? LAND_LABELS[f.cls ?? 'other'] : land?.kicker ?? 'Tax parcel' }}</div>
        <div class="title selectable">{{ isPublic ? f.unit_name || f.owner : parcelId ? `Parcel ${parcelId}` : 'Property lines' }}</div>
        <div class="sub">{{ [f.acres ? formatAcres(f.acres, true) : null, county].filter(Boolean).join(' · ') }}</div>
        <div v-if="!isPublic && land?.public" class="sub" data-test="public-land">On public land: {{ land.name }}</div>
        <div v-if="!isPublic && land?.public" class="sub check">{{ PUBLIC_LAND_CHECK }}</div>
      </div>

      <UiSection v-if="isPublic" title="Public land">
        <UiRow label="Managed by" :value="f.owner" />
        <UiRow v-if="f.owner2 && f.owner2 !== f.owner" label="Owned by" :value="f.owner2" />
        <UiRow label="Public access" :value="ACCESS_LABELS[f.access ?? ''] ?? f.access ?? 'Unknown'" />
        <UiRow v-if="f.legal" label="Type of land" :value="designationName(f.legal)" data-test="designation" />
        <UiRow v-if="attrs.Loc_Mang" label="Local manager" :value="attrs.Loc_Mang" />
        <p class="muted pad" style="margin: 0">
          Public land data (PAD-US, from the USGS) shows ownership, not hunting rules. Check the managing agency’s regulations, seasons and any closures before you hunt.
        </p>
      </UiSection>
      <template v-else>
        <UiSection v-if="withheld" title="Why there’s no parcel information">
          <p class="muted pad" style="margin: 0">{{ withheld }}</p>
        </UiSection>
        <UiSection title="Who owns this?">
          <div class="form">
            <OfficialRecordButton :f="f" :src="src" />
            <div class="muted">
              Cheap Hunter doesn’t download who owns land. The county or state keeps the official ownership records; confirm ownership
              with them before you ask for permission.
            </div>
          </div>
        </UiSection>
      </template>

      <UiSection v-if="!isPublic" title="Permission tracker">
        <div class="chips" style="padding: 12px 12px 0">
          <UiChip v-for="c in CONTACT_STATUSES" :key="c.id" :label="c.label" :active="status === c.id" :color="c.color" @click="pickStatus(c.id)" />
        </div>
        <div class="form">
          <div class="keep" :class="{ nj: withheld }" role="note" data-test="contact-note">
            <p v-if="withheld" class="nj-text" data-test="contact-nj-note">
              <MdiIcon name="scale-balance" :size="18" /> <span>{{ CONTACT_NJ_NOTE }}</span>
            </p>
            <p>
              <MdiIcon name="cellphone-lock" :size="18" /> <span>{{ CONTACT_STORAGE_NOTE }}</span>
            </p>
            <button type="button" class="keep-link" data-test="backup-settings" @click="push('/more')">Backup settings ›</button>
          </div>
          <label class="field">
            <span class="field-label">Landowner’s name</span>
            <input v-model="contactName" class="ch-input" autocapitalize="words" placeholder="You type it" />
          </label>
          <label class="field">
            <span class="field-label">Phone</span>
            <input v-model="phone" class="ch-input" type="tel" placeholder="If you get it" />
          </label>
          <label class="field">
            <span class="field-label">Email</span>
            <input v-model="email" class="ch-input" type="email" autocapitalize="none" placeholder="If you get it" />
          </label>
          <label class="field">
            <span class="field-label">Notes</span>
            <textarea v-model="notes" class="ch-input" placeholder="Who you talked to, rules, dates…" />
          </label>
          <div style="display: flex; gap: 8px">
            <UiButton style="flex: 1" :title="saved ? 'Saved' : 'Save'" :icon="saved ? 'check' : 'content-save-outline'" @click="save" />
            <UiButton v-if="phone" title="Call" kind="secondary" icon="phone" @click="openExternal(`tel:${phone}`)" />
          </div>
          <PermissionDocs :feature-key="f.key" @change="(tracked = true), mapBus.bumpData()" />
          <UiButton v-if="tracked" title="Remove from contacts" kind="danger" icon="trash-can-outline" @click="removeContact" />
          <div class="muted">Your own notes: nothing here comes from land records.</div>
        </div>
      </UiSection>

      <UiSection :title="isPublic || withheld ? 'Location' : 'Parcel'">
        <UiRow v-if="parcelId" label="Parcel ID" :value="parcelId" selectable @click="copy(parcelId)">
          <template #right><span class="link">Copy</span></template>
        </UiRow>
        <UiRow v-if="county && !isPublic" label="County" :value="county" />
        <UiRow v-if="f.acres" label="Size" :value="formatAcres(f.acres, true)" />
        <UiRow label="Center" :value="formatCoord(center[0], center[1], settings.coordFormat)" @click="copy(formatCoord(center[0], center[1], settings.coordFormat))">
          <template #right><span class="link">Copy</span></template>
        </UiRow>
        <UiRow v-if="!isPublic" label="Source" :value="src?.name ?? f.source_id" />
      </UiSection>

      <UiSection>
        <UiRow label="Show on map" icon="map-outline" @click="showOnMap(f)" />
        <UiRow v-if="!isPublic" label="Share location" icon="share-variant" @click="share" />
      </UiSection>
      <p class="muted" style="margin: 16px; font-size: 11px">
        Source: {{ src?.attribution ?? f.source_id }}. Updated {{ new Date(f.updated).toLocaleDateString() }}. Provided as-is with no guarantee of
        accuracy: public records may be out of date or wrong, and boundaries are approximate and not a legal survey. This is not permission to enter.
      </p>
    </template>
    <UiEmpty
      v-else-if="missing"
      icon="map-marker-off-outline"
      title="This land isn't on this phone"
      :body="orphan ? 'Its land data was removed from this phone, but your saved contact is still here.' : 'The link may be old, or that area\'s land data was removed. Find it again on the map.'"
      data-test="parcel-missing"
    >
      <div v-if="orphan" class="orphan" data-test="parcel-orphan">
        <div v-if="orphan.owner" class="orphan-name">{{ orphan.owner }}</div>
        <div v-if="CONTACT_STATUSES.find((x) => x.id === orphan!.status)" class="muted">{{ CONTACT_STATUSES.find((x) => x.id === orphan!.status)!.label }}</div>
        <div v-if="orphan.phone">{{ orphan.phone }}</div>
        <div v-if="orphan.email">{{ orphan.email }}</div>
        <div v-if="orphan.notes" class="orphan-notes">{{ orphan.notes }}</div>
      </div>
      <div class="missing-btns">
        <UiButton v-if="orphan?.phone" title="Call" icon="phone" data-test="orphan-call" @click="openExternal(`tel:${orphan.phone}`)" />
        <UiButton v-if="orphan" title="Remove from contacts" kind="danger" icon="trash-can-outline" data-test="orphan-remove" @click="removeOrphan" />
        <UiButton title="Back to the map" icon="map-outline" @click="toMap()" />
      </div>
    </UiEmpty>
  </AppPage>
</template>

<style scoped>
.orphan {
  margin-top: 12px;
  width: 100%;
  max-width: 320px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-wrap: anywhere;
}
.orphan-name {
  font-weight: 600;
}
.orphan-notes {
  white-space: pre-wrap;
}
.missing-btns {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  width: 100%;
  max-width: 320px;
}
.header {
  background: var(--ch-card);
  padding: 16px;
  border-left: 8px solid #999;
  border-bottom: 1px solid var(--ch-line);
}
.kicker {
  font-size: 12px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
}
.title {
  font-size: 22px;
  font-weight: 800;
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.check {
  font-size: 12px;
}
.sub {
  font-size: 14px;
  color: var(--ch-sub);
  margin-top: 3px;
}
.selectable {
  user-select: text;
}
.link {
  color: var(--ch-brand-ink);
  font-weight: 600;
}
.keep {
  border-left: 4px solid var(--ch-brand);
  background: var(--ch-soft);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 14px;
  color: var(--ch-ink);
}
.keep.nj {
  border-left-color: #e2a100;
  background: rgba(226, 161, 0, 0.14);
}
.keep p {
  margin: 0 0 6px;
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.keep p:last-of-type {
  margin-bottom: 0;
}
.nj-text {
  font-weight: 600;
}
.keep-link {
  background: none;
  border: 0;
  padding: 0 0 0 26px;
  min-height: 40px;
  font: inherit;
  font-weight: 600;
  color: var(--ch-brand-ink);
  cursor: pointer;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.field-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
}
.form {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
