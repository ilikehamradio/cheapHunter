<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import OwnerLookupSection from '../components/OwnerLookupSection.vue';
import PermissionDocs from '../components/PermissionDocs.vue';
import AppPage from '../components/ui/AppPage.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { toast } from '../composables/dialogs';
import { useNav } from '../composables/nav';
import { getFeature, parcelsByOwner, type FeatureRow } from '../lib/db';
import { formatCoord } from '../lib/geo';
import { allSources } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { CONTACT_STATUSES, getContact, saveContact } from '../lib/markups';
import { copyText, openExternal, openUrl, shareText } from '../lib/platform/share';
import { ACCESS_LABELS, LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import { money, permissionLetter, recordLink } from '../lib/records';
import { settings } from '../lib/settings';
import type { Bbox, DataSource } from '../lib/sources';

const route = useRoute();
const { toMap } = useNav();
const f = ref<FeatureRow | null>(null);
const src = ref<DataSource | null>(null);
const others = ref<FeatureRow[]>([]);
const status = ref('none');
const phone = ref('');
const email = ref('');
const notes = ref('');
const myName = ref('');
const saved = ref(false);
const lookupEl = ref<HTMLElement | null>(null);

watch(
  () => route.params.key as string | undefined,
  async (key) => {
    if (!key) return;
    const row = await getFeature(key);
    f.value = row;
    if (!row) return;
    src.value = (await allSources()).find((x) => x.id === row.source_id) ?? null;
    others.value = row.kind === 'parcel' && row.owner ? await parcelsByOwner(row.owner, row.key) : [];
    const c = await getContact(row.key);
    status.value = c?.status ?? 'none';
    phone.value = c?.phone ?? '';
    email.value = c?.email ?? '';
    notes.value = c?.notes ?? '';
    if (route.query.focus === 'contact') {
      await nextTick();
      setTimeout(() => lookupEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    }
  },
  { immediate: true },
);

const isPublic = computed(() => f.value?.kind === 'public');
const attrs = computed<Record<string, any>>(() => (f.value?.attrs ? JSON.parse(f.value.attrs) : {}));
const attrRows = computed(() =>
  Object.entries(attrs.value)
    .filter(([k, v]) => v !== null && v !== '' && v !== ' ' && k !== '__source')
    .slice(0, 60),
);
const center = computed<[number, number]>(() => (f.value ? [(f.value.minx + f.value.maxx) / 2, (f.value.miny + f.value.maxy) / 2] : [0, 0]));
const record = computed(() => (f.value ? recordLink(f.value, src.value) : null));

async function save() {
  if (!f.value) return;
  await saveContact({ feature_key: f.value.key, owner: f.value.owner, status: status.value, phone: phone.value || null, email: email.value || null, notes: notes.value || null });
  mapBus.bumpData();
  saved.value = true;
  setTimeout(() => (saved.value = false), 1500);
}
async function copy(text: string) {
  await copyText(text);
  await toast('Copied');
}
function showOnMap(o: FeatureRow) {
  mapBus.flyTo({ bbox: [o.minx, o.miny, o.maxx, o.maxy] as Bbox, selectKey: o.key });
  toMap();
}
async function share() {
  const x = f.value!;
  await shareText(`${x.owner}\n${x.mail ?? ''}\n${x.acres?.toFixed(1)} ac · ${x.county ?? ''}\nParcel ${x.parcel_no ?? ''}\n${formatCoord(center.value[0], center.value[1], 'dd')}`, 'Parcel');
}
async function shareLetter() {
  if ((await shareText(permissionLetter(f.value!, myName.value), 'Permission letter')) === 'copied') await toast('Letter copied');
}
</script>

<template>
  <AppPage :title="f ? (isPublic ? 'Public Land' : 'Private Property') : 'Property'">
    <template v-if="f">
      <div class="header" :style="{ borderLeftColor: LAND_COLORS[f.cls ?? 'other'] ?? '#999' }">
        <div class="kicker">{{ isPublic ? LAND_LABELS[f.cls ?? 'other'] : 'Private Land' }}</div>
        <div class="title selectable">{{ isPublic ? f.unit_name || f.owner : f.owner || 'Owner not listed' }}</div>
        <div v-if="f.owner2 && !isPublic" class="sub selectable">{{ f.owner2 }}</div>
        <div class="sub">{{ [f.acres ? `${f.acres.toFixed(2)} acres` : null, f.county].filter(Boolean).join(' · ') }}</div>
      </div>

      <UiSection v-if="isPublic" title="Public land">
        <UiRow label="Managed by" :value="f.owner" />
        <UiRow v-if="f.owner2 && f.owner2 !== f.owner" label="Owned by" :value="f.owner2" />
        <UiRow label="Public access" :value="ACCESS_LABELS[f.access ?? ''] ?? f.access ?? 'Unknown'" />
        <UiRow v-if="f.legal" label="Designation" :value="f.legal" />
        <UiRow v-if="attrs.Loc_Mang" label="Local manager" :value="attrs.Loc_Mang" />
        <p class="muted pad" style="margin: 0">
          PAD-US shows ownership, not hunting rules. Check the managing agency’s regulations, seasons and any closures before you hunt.
        </p>
      </UiSection>
      <UiSection v-else title="Owner contact (public record)">
        <UiRow label="Owner" :value="f.owner" selectable />
        <UiRow v-if="f.mail" label="Mailing address" :value="f.mail" selectable @click="copy(`${f.owner ?? ''}\n${f.mail}`)">
          <template #right><span class="link">Copy</span></template>
        </UiRow>
        <UiRow v-else-if="record" label="Mailing address" :sub="`Not in the map data — shown on the ${record.label}`" icon="bank-outline" @click="openUrl(record.url)">
          <template #right><span class="link">Open</span></template>
        </UiRow>
        <UiRow v-else label="Mailing address" value="Not published by this county" />
        <UiRow v-if="f.site" label="Property address" :value="f.site" selectable />
        <div class="btn-row">
          <UiButton
            v-if="f.mail"
            title="Open in Maps"
            kind="secondary"
            icon="map-search-outline"
            @click="openExternal(`geo:0,0?q=${encodeURIComponent(f.mail!)}`)"
          />
          <UiButton title="Share" kind="secondary" icon="share-variant" @click="share" />
        </div>
        <p class="muted" style="margin: 0; padding: 0 14px 12px">
          Assessor records include names and mailing addresses only; phone numbers aren’t part of public land records. A mailed letter is the most reliable first
          contact.
        </p>
      </UiSection>

      <div v-if="!isPublic" ref="lookupEl">
        <OwnerLookupSection :f="f" :src="src" />
      </div>

      <UiSection v-if="!isPublic" title="Permission tracker">
        <div class="chips" style="padding: 12px 12px 0">
          <UiChip v-for="c in CONTACT_STATUSES" :key="c.id" :label="c.label" :active="status === c.id" :color="c.color" @click="status = c.id" />
        </div>
        <div class="form">
          <input v-model="phone" class="ch-input" type="tel" placeholder="Phone (if you get it)" />
          <input v-model="email" class="ch-input" type="email" autocapitalize="none" placeholder="Email" />
          <textarea v-model="notes" class="ch-input" placeholder="Notes: who you talked to, rules, dates…" />
          <div style="display: flex; gap: 8px">
            <UiButton style="flex: 1" :title="saved ? 'Saved' : 'Save'" :icon="saved ? 'check' : 'content-save-outline'" @click="save" />
            <UiButton v-if="phone" title="Call" kind="secondary" icon="phone" @click="openExternal(`tel:${phone}`)" />
          </div>
          <PermissionDocs :feature-key="f.key" :owner="f.owner" @change="mapBus.bumpData()" />
        </div>
      </UiSection>

      <UiSection v-if="!isPublic && f.mail" title="Ask for permission">
        <div class="form">
          <input v-model="myName" class="ch-input" placeholder="Your name (for the letter)" />
          <div style="display: flex; gap: 8px">
            <UiButton style="flex: 1" title="Share letter" icon="email-outline" @click="shareLetter" />
            <UiButton title="Copy" kind="secondary" icon="content-copy" @click="copy(permissionLetter(f, myName))" />
          </div>
          <div class="muted">Generates a polite, pre-addressed hunting permission request you can print and mail.</div>
        </div>
      </UiSection>

      <UiSection title="Parcel record">
        <UiRow v-if="f.parcel_no" label="Parcel ID" :value="f.parcel_no" selectable />
        <UiRow v-if="f.value" label="Assessed / market value" :value="money(f.value)" />
        <UiRow v-if="f.legal && !isPublic" label="Legal description" :value="f.legal" selectable />
        <UiRow label="Center" :value="formatCoord(center[0], center[1], settings.coordFormat)" @click="copy(formatCoord(center[0], center[1], settings.coordFormat))">
          <template #right><span class="link">Copy</span></template>
        </UiRow>
        <UiRow v-for="[k, v] in attrRows" :key="k" :label="k" :value="String(v)" selectable />
      </UiSection>

      <UiSection v-if="others.length" :title="`Other land owned by ${f.owner} (${others.length})`">
        <UiRow
          v-for="o in others"
          :key="o.key"
          :label="`${o.acres?.toFixed(1) ?? '?'} ac${o.county ? ` · ${o.county}` : ''}`"
          :sub="o.site ?? undefined"
          @click="showOnMap(o)"
        />
      </UiSection>

      <UiSection>
        <UiRow label="Show on map" icon="map-outline" @click="showOnMap(f)" />
      </UiSection>
      <p class="muted" style="margin: 16px; font-size: 11px">
        Source: {{ src?.attribution ?? f.source_id }}. Updated {{ new Date(f.updated).toLocaleDateString() }}. Public records may be out of date; boundaries are approximate
        and not a legal survey.
      </p>
    </template>
  </AppPage>
</template>

<style scoped>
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
.sub {
  font-size: 14px;
  color: var(--ch-sub);
  margin-top: 3px;
}
.selectable {
  user-select: text;
}
.link {
  color: var(--ch-brand);
  font-weight: 600;
}
.btn-row {
  display: flex;
  gap: 8px;
  padding: 12px;
  flex-wrap: wrap;
}
.form {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
