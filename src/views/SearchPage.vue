<script setup lang="ts">
import { IonContent, IonHeader, IonPage, IonToolbar, IonButtons, IonBackButton, onIonViewDidEnter } from '@ionic/vue';
import { computed, onMounted, ref, watch } from 'vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import { useNav } from '../composables/nav';
import { searchOwners, type FeatureRow } from '../lib/db';
import { searchPlaces, type Place } from '../lib/geocode';
import { formatCoord, parseCoordinates } from '../lib/geo';
import { allSources, normalize, queryOwnerOnline, storeSingleFeature, type NormalizedFeature } from '../lib/landData';
import { mapBus } from '../lib/mapBus';
import { listWaypoints, type Waypoint } from '../lib/markups';
import { LAND_LABELS } from '../lib/publicLand';
import { settings } from '../lib/settings';
import { bboxIntersects, type Bbox } from '../lib/sources';

const { toMap } = useNav();
const input = ref<HTMLInputElement | null>(null);
const q = ref('');
const local = ref<FeatureRow[]>([]);
const wps = ref<Waypoint[]>([]);
const places = ref<Place[]>([]);
const online = ref<NormalizedFeature[] | null>(null);
const busy = ref(false);
const err = ref<string | null>(null);
let allWps: Waypoint[] = [];

onMounted(async () => (allWps = await listWaypoints()));
onIonViewDidEnter(() => input.value?.focus());

let timer: ReturnType<typeof setTimeout> | undefined;
watch(q, (text) => {
  online.value = null;
  places.value = [];
  err.value = null;
  clearTimeout(timer);
  const t = text.trim();
  if (t.length < 2) {
    local.value = [];
    wps.value = [];
    return;
  }
  timer = setTimeout(async () => {
    local.value = await searchOwners(t);
    const lower = t.toLowerCase();
    wps.value = allWps.filter((w) => w.name.toLowerCase().includes(lower) || (w.notes ?? '').toLowerCase().includes(lower)).slice(0, 20);
  }, 250);
});

const coords = computed(() => parseCoordinates(q.value));

/** Fly to a result and drop a pin on it (`label` = what the pin says). Waypoints already have their own marker. */
function go(bbox?: Bbox, c?: [number, number], key?: string, label?: string) {
  const at: [number, number] | undefined = c ?? (bbox ? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] : undefined);
  mapBus.setSearchPin(at && label ? { coord: at, label } : null);
  mapBus.flyTo({ bbox, center: c, zoom: 16, selectKey: key });
  toMap();
}

async function searchOnline() {
  busy.value = true;
  err.value = null;
  try {
    const [cx, cy] = mapBus.center;
    const here: Bbox = [cx - 0.01, cy - 0.01, cx + 0.01, cy + 0.01];
    const srcs = (await allSources()).filter((x) => x.kind === 'parcel' && settings.enabledSources[x.id] !== false && bboxIntersects(x.bbox, here));
    if (!srcs.length) throw new Error('No parcel source covers the area the map is centered on. Add one in Data Sources.');
    const results: NormalizedFeature[] = [];
    const failed: string[] = [];
    for (const src of srcs) {
      if (src.protocol === 'identify') {
        failed.push(`${src.coverage}: this state's service only supports searching downloaded areas`);
        continue;
      }
      try {
        for (const f of await queryOwnerOnline(src, q.value.trim())) {
          const n = normalize(src, f);
          if (n) results.push({ ...n, attrs: { ...n.attrs, __source: src.id } });
        }
      } catch (e: any) {
        failed.push(`${src.coverage}: ${e?.message ?? e}`);
      }
    }
    online.value = results;
    if (failed.length) err.value = failed.join('\n');
  } catch (e: any) {
    err.value = e?.message ?? String(e);
  } finally {
    busy.value = false;
  }
}

/** Save an online result so it can be opened (and kept offline). */
async function openOnline(n: NormalizedFeature) {
  const b = await storeSingleFeature(n, n.attrs.__source);
  mapBus.bumpData();
  go(b, undefined, n.key, n.owner || 'Search result');
}

async function geocode() {
  busy.value = true;
  err.value = null;
  try {
    places.value = await searchPlaces(q.value);
    if (!places.value.length) err.value = 'No places found.';
  } catch {
    err.value = 'Place search needs a connection.';
  } finally {
    busy.value = false;
  }
}

const featureTitle = (f: FeatureRow) => (f.kind === 'public' ? f.unit_name || f.owner || '' : f.owner || 'Unknown');
const featureSub = (f: FeatureRow) =>
  f.kind === 'public' ? (LAND_LABELS[f.cls ?? ''] ?? 'Public land') : `${f.acres?.toFixed(1) ?? '?'} ac · ${f.county ?? ''}${f.mail ? ` · ${f.mail}` : ''}`;
</script>

<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button default-href="/" text="" /></ion-buttons>
        <div class="bar">
          <MdiIcon name="magnify" :size="20" color="var(--ch-sub)" />
          <input
            ref="input"
            v-model="q"
            class="q"
            type="search"
            enterkeyhint="search"
            autocomplete="off"
            autocorrect="off"
            placeholder="Owner name, parcel ID, waypoint, town or lat, lon"
          />
          <button v-if="q" class="clear" aria-label="Clear" @click="q = ''"><MdiIcon name="close-circle" :size="18" color="var(--ch-sub)" /></button>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <button v-if="coords" class="result" @click="go(undefined, coords, undefined, formatCoord(coords[0], coords[1], 'dd'))">
        <MdiIcon name="crosshairs-gps" color="var(--ch-brand)" />
        <div class="rb"><div class="rt">Go to coordinates</div><div class="muted">{{ formatCoord(coords[0], coords[1], 'dd') }}</div></div>
      </button>

      <div v-if="local.length" class="head">Downloaded land records</div>
      <button
        v-for="f in local"
        :key="f.key"
        class="result"
        @click="go([f.minx, f.miny, f.maxx, f.maxy], undefined, f.key, featureTitle(f) || 'Search result')"
      >
        <MdiIcon :name="f.kind === 'public' ? 'pine-tree' : 'home-city-outline'" color="var(--ch-brand)" />
        <div class="rb"><div class="rt">{{ featureTitle(f) }}</div><div class="muted clamp">{{ featureSub(f) }}</div></div>
      </button>

      <div v-if="wps.length" class="head">Waypoints</div>
      <button v-for="w in wps" :key="w.id" class="result" @click="go(undefined, [w.lon, w.lat])">
        <MdiIcon name="map-marker" color="var(--ch-brand)" />
        <div class="rb"><div class="rt">{{ w.name }}</div><div v-if="w.notes" class="muted clamp">{{ w.notes }}</div></div>
      </button>

      <div v-if="places.length" class="head">Places</div>
      <button v-for="(p, i) in places" :key="i" class="result" @click="go(undefined, [p.lon, p.lat], undefined, q.trim())">
        <MdiIcon name="city-variant-outline" color="var(--ch-brand)" />
        <div class="rb"><div class="rt">{{ p.label.split(',')[0] }}</div><div class="muted clamp">{{ p.label }}</div></div>
      </button>

      <div v-if="online" class="head">Online county records ({{ online.length }})</div>
      <button v-for="n in online ?? []" :key="n.key" class="result" @click="openOnline(n)">
        <MdiIcon name="cloud-search-outline" color="var(--ch-brand)" />
        <div class="rb">
          <div class="rt">{{ n.owner || 'Unknown' }}</div>
          <div class="muted clamp">{{ n.acres?.toFixed(1) ?? '?' }} ac · {{ n.county }} {{ n.mail ? `· ${n.mail}` : '' }}</div>
        </div>
      </button>

      <div v-if="q.trim().length >= 3 && !coords" class="online">
        <div v-if="busy" class="muted">Searching…</div>
        <div v-if="err" class="err">{{ err }}</div>
        <UiButton title="Search owner name online (this state)" kind="secondary" icon="cloud-search-outline" :disabled="busy" @click="searchOnline" />
        <UiButton title="Search places" kind="secondary" icon="city-variant-outline" :disabled="busy" @click="geocode" />
      </div>
      <div class="page-bottom-space" />
    </ion-content>
  </ion-page>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 12px 6px 0;
  padding: 0 12px;
  background: var(--ch-card);
  border-radius: 12px;
  border: 1px solid var(--ch-line);
}
.q {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  padding: 12px 0;
  font-size: 16px;
  background: none;
  color: var(--ch-ink);
  font-family: inherit;
}
.q::-webkit-search-cancel-button {
  display: none;
}
.clear {
  background: none;
  border: 0;
  padding: 4px;
}
.head {
  font-size: 12px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
  padding: 14px 16px 6px;
}
.result {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  background: var(--ch-card);
  border: 0;
  border-bottom: 1px solid var(--ch-line);
  padding: 12px 16px;
  text-align: left;
  font-family: inherit;
  color: var(--ch-ink);
}
.rb {
  flex: 1;
  min-width: 0;
}
.rt {
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.online {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.err {
  color: var(--ch-danger);
  white-space: pre-line;
}
</style>
