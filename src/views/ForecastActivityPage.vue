<script setup lang="ts">
// Recent activity from the paired forecast server: visits and sighting counts, text only. Fetched when the screen
// opens or on pull-to-refresh, never in the background, and not saved on the phone. The server's state-law notice
// shows every time, and the server enforces the key's scope and camera limits (403 otherwise).
import { IonRefresher, IonRefresherContent, onIonViewWillEnter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import AppPage from '../components/ui/AppPage.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { useNav } from '../composables/nav';
import {
  ACTIVITY_NOTICE, camerasIn, canSeeActivity, explainError, forecastServer, getActivity, getProperties, loadPairing, parseLocal, selectionFor,
  visitSummary, type Activity, type ServerProperty, type Visit,
} from '../lib/forecastServer';
import { HttpError } from '../lib/platform/http';
import FixAnimalSheet from '../components/FixAnimalSheet.vue';
import { canFixAnimals, FixNeedsUpdate, queueFix, type FixPick } from '../lib/fixAnimal';
import { toast } from '../composables/dialogs';

const { push } = useNav();
const route = useRoute();
const pairing = computed(() => forecastServer.pairing);
const allowed = computed(() => canSeeActivity(pairing.value));

const activity = ref<Activity | null>(null);
const properties = ref<ServerProperty[] | null>(null);
const loading = ref(false);
const err = ref<string | null>(null);
/** 401: the key was revoked. 403: this key may not see activity (or that camera). */
const refused = ref<401 | 403 | null>(null);

const propertyId = computed(() => {
  const v = Number(route.query.property);
  return route.query.property !== undefined && Number.isInteger(v) ? v : undefined;
});
const cameraId = computed(() => (typeof route.query.camera === 'string' && route.query.camera ? route.query.camera : undefined));

const cameraNames = computed(() => new Map(camerasIn(properties.value).map((c) => [c.camera, c.name])));
/** Species as names elsewhere in the app: "Doe", not "doe". */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const propertyName = (id?: number) => properties.value?.find((p) => p.property_id === id)?.name;
const scopeLabel = computed(() => {
  if (cameraId.value) return cameraNames.value.get(cameraId.value) ?? cameraId.value;
  if (propertyId.value !== undefined) return propertyName(propertyId.value) ?? 'This property';
  return pairing.value?.role === 'admin' ? 'All cameras' : 'Every camera this key can see';
});

// "Wrong animal?" under a visit (owner only): which of its animals is wrong first, when it saw more than one kind
const fixable = computed(() => canFixAnimals(pairing.value));
const fixing = ref<{ id: number; from: string | null } | null>(null);
/** Visits with a fix on its way to the server. */
const saving = reactive(new Set<number>());
const kinds = (v: Visit) => Object.keys(v.animals);
function toggleFix(v: Visit) {
  const k = kinds(v);
  fixing.value = fixing.value?.id === v.visit_id ? null : { id: v.visit_id, from: k.length === 1 ? k[0] : null };
}
/** Picked: the picker closes, the visit shows it at once and it's saved in the background; back as it was if that fails. */
function picked(v: Visit, from: string | null, p: FixPick) {
  fixing.value = null;
  const before = v.animals;
  const next = { ...before };
  const n = (from && before[from]) || 1;
  if (from) delete next[from];
  else for (const k of Object.keys(next)) delete next[k];
  if (p.group !== 'none' && p.group !== 'people') next[p.label] = Math.max(next[p.label] ?? 0, p.count ?? n);
  v.animals = next;
  saving.add(v.visit_id);
  queueFix(p)
    .then(() => load(), (e) => {
      v.animals = before;
      void toast(`That fix wasn't saved, so the visit is back as it was. ${e instanceof FixNeedsUpdate ? e.message : explainError(e)}`, 4000);
    })
    .finally(() => saving.delete(v.visit_id));
}

function when(v: Visit): string {
  const a = parseLocal(v.start_ts),
    b = parseLocal(v.end_ts);
  const day = a.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const t = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return Number.isNaN(a.getTime()) ? v.start_ts : `${day} · ${t(a)}${b.getTime() > a.getTime() ? ` – ${t(b)}` : ''}`;
}
function where(v: Visit): string {
  const cams = v.cameras.map((c) => cameraNames.value.get(c) ?? c).join(', ');
  const prop = propertyId.value === undefined && (properties.value?.length ?? 0) > 1 ? propertyName(v.property_id) : undefined;
  return [prop, cams].filter(Boolean).join(' · ');
}

async function load() {
  if (!pairing.value || !allowed.value) return;
  loading.value = true;
  err.value = null;
  try {
    const [a, props] = await Promise.all([getActivity(selectionFor(propertyId.value, cameraId.value)), getProperties().catch(() => properties.value)]);
    activity.value = a;
    properties.value = props;
    refused.value = null;
  } catch (e) {
    activity.value = null;
    refused.value = e instanceof HttpError && (e.status === 401 || e.status === 403) ? e.status : null;
    err.value =
      refused.value === 403
        ? "This key isn't allowed to see activity here. The server's owner decides what a share key can read."
        : refused.value === 401
          ? 'The server no longer accepts this key. It may have been revoked: ask for a new one, or pair again.'
          : explainError(e);
  } finally {
    loading.value = false;
  }
}

onIonViewWillEnter(async () => {
  if (!forecastServer.loaded) await loadPairing();
  activity.value = null;
  await load();
});

async function refresh(ev: CustomEvent) {
  await load();
  (ev.target as any)?.complete?.();
}
</script>

<template>
  <AppPage title="Recent activity">
    <ion-refresher v-if="pairing && allowed" slot="fixed" @ion-refresh="refresh">
      <ion-refresher-content />
    </ion-refresher>

    <div class="banner notice" role="note"><MdiIcon name="scale-balance" :size="18" /> {{ ACTIVITY_NOTICE }}</div>

    <div v-if="!pairing" class="pad muted">No forecast server paired.</div>
    <div v-else-if="!allowed" class="pad muted">This key can read the forecast only. Activity is up to the server's owner.</div>
    <template v-else>
      <div v-if="err" class="banner bad">
        {{ err }}
        <UiButton v-if="refused === 401" title="Pair again" kind="secondary" icon="qrcode-scan" @click="push('/forecast/pair')" />
      </div>
      <div v-if="loading && !activity" class="loading"><span class="spinner" /> Loading activity…</div>

      <template v-if="activity">
        <UiSection :title="`Last ${activity.days} days · ${scopeLabel}`">
          <UiRow v-for="l in activity.labels" :key="l.label" :label="cap(l.label)" :value="`${l.sightings} sighting${l.sightings === 1 ? '' : 's'}`" />
          <div v-if="!activity.labels.length" class="pad muted">No sightings in this time.</div>
        </UiSection>
        <UiSection title="Visits">
          <template v-for="v in activity.visits" :key="v.visit_id">
            <UiRow :label="`${visitSummary(v)}${saving.has(v.visit_id) ? ' · saving…' : ''}`" :sub="`${when(v)}${where(v) ? ' · ' + where(v) : ''}`" />
            <div v-if="fixable" class="fixrow">
              <button type="button" class="fixbtn" data-test="visit-fix" :aria-expanded="fixing?.id === v.visit_id" @click="toggleFix(v)">Wrong animal?</button>
            </div>
            <div v-if="fixing && fixing.id === v.visit_id" class="fixpad">
              <div v-if="!fixing.from" class="which" role="group" aria-label="Which animal is wrong?" data-test="visit-fix-which">
                <span>Which one is wrong?</span>
                <UiChip v-for="k in kinds(v)" :key="k" :label="cap(k)" @click="fixing.from = k" />
                <UiChip label="Close" @click="fixing = null" />
              </div>
              <FixAnimalSheet
                v-else
                :target="{ visit_id: v.visit_id, from: fixing.from ?? undefined }"
                :from="fixing.from"
                :was="`${fixing.from ? cap(fixing.from) + ' · ' : ''}${when(v)}`"
                :most="fixing.from ? v.animals[fixing.from] ?? 1 : 1"
                what="This visit"
                @close="fixing = null"
                @pick="(p) => picked(v, fixing!.from, p)"
              />
            </div>
          </template>
          <div v-if="!activity.visits.length" class="pad muted">No visits in this time.</div>
        </UiSection>
        <p class="muted foot">Text and counts from your CheapHunter Forecast server, newest first. Photos stay on the server.</p>
      </template>
    </template>
  </AppPage>
</template>

<style scoped>
.banner {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ch-soft);
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.notice {
  flex-direction: row;
  align-items: flex-start;
  background: #fff4d6;
  color: #5b4500;
}
.bad {
  background: var(--ch-danger-soft);
  color: var(--ch-danger);
}
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px;
  color: var(--ch-sub);
}
.spinner {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.fixrow {
  padding: 0 16px;
  margin-top: -6px;
}
.fixbtn {
  min-height: 44px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--ch-ink);
  text-decoration: underline;
  font: inherit;
  font-size: 14px;
}
.fixpad {
  padding: 0 12px 12px;
}
.which {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.foot {
  margin: 16px;
  font-size: 11px;
}
</style>
