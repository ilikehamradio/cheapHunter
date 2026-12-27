<script setup lang="ts">
import { IonContent, IonHeader, IonPage, IonToolbar, IonButtons, IonBackButton, onIonViewDidEnter } from '@ionic/vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import MdiIcon from '../components/ui/MdiIcon.vue';
import UiButton from '../components/ui/UiButton.vue';
import { useNav } from '../composables/nav';
import { getDb, type FeatureRow } from '../lib/db';
import { OSM_COPYRIGHT_URL, searchPlaces, type Place } from '../lib/geocode';
import { openUrl } from '../lib/platform/share';
import { formatAcres, formatCoord, parseCoordinates } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { listWaypoints, spotMatches, type Waypoint } from '../lib/markups';
import { LAND_LABELS } from '../lib/publicLand';
import type { Bbox } from '../lib/sources';

const { toMap } = useNav();
const input = ref<HTMLInputElement | null>(null);
const q = ref('');
const local = ref<LandHit[]>([]);
const wps = ref<Waypoint[]>([]);
const places = ref<Place[]>([]);
const busy = ref(false);
const err = ref<string | null>(null);
/** The text the phone's own results (land, spots) are for: they've come back for what's typed. */
const localFor = ref('');
let allWps: Waypoint[] = [];

type LandHit = Pick<FeatureRow, 'key' | 'kind' | 'parcel_no' | 'acres' | 'county' | 'cls' | 'unit_name' | 'owner' | 'minx' | 'miny' | 'maxx' | 'maxy'>;
/** Downloaded land by exact parcel ID, or public land by name. Never searches by owner. */
async function searchLand(t: string): Promise<LandHit[]> {
  const db = await getDb();
  return db.all<LandHit>(
    `SELECT key, kind, parcel_no, acres, county, cls, unit_name, owner, minx, miny, maxx, maxy
       FROM features
      WHERE (kind = 'parcel' AND parcel_no = ?) OR (kind = 'public' AND unit_name LIKE ?)
      ORDER BY acres DESC
      LIMIT 50`,
    t,
    `%${t.replace(/[%_]/g, '')}%`,
  );
}

onMounted(async () => (allWps = await listWaypoints()));
const route = useRoute();
onIonViewDidEnter(() => {
  // an address another app sent (geo:0,0?q=…): search for it
  if (typeof route.query.q === 'string' && route.query.q) q.value = route.query.q;
  input.value?.focus();
});

let timer: ReturnType<typeof setTimeout> | undefined;
watch(q, (text) => {
  places.value = [];
  err.value = null;
  clearTimeout(timer);
  const t = text.trim();
  if (t.length < 2) {
    local.value = [];
    wps.value = [];
    localFor.value = '';
    return;
  }
  timer = setTimeout(async () => {
    local.value = await searchLand(t).catch(() => []);
    wps.value = allWps.filter((w) => spotMatches(w, t)).slice(0, 20);
    localFor.value = t;
  }, 250);
});

const coords = computed(() => parseCoordinates(q.value));
/** Long enough to look up online (and not coordinates, which need no lookup). */
const canLookUp = computed(() => q.value.trim().length >= 3 && !coords.value);
/** The phone's own results are in for what's typed, and there are none. */
const nothingLocal = computed(() => canLookUp.value && localFor.value === q.value.trim() && !local.value.length && !wps.value.length);

/** The keyboard's Enter / Search key: coordinates go straight there; anything else is looked up online, like the button. */
function onEnter() {
  input.value?.blur(); // the keyboard goes away, so the results show
  if (coords.value) go(undefined, coords.value, undefined, formatCoord(coords.value[0], coords.value[1], 'dd'));
  else if (canLookUp.value && !busy.value) void geocode();
}

/** Fly to a result and drop a pin on it (`label` = what the pin says). Waypoints already have their own marker. */
function go(bbox?: Bbox, c?: [number, number], key?: string, label?: string) {
  const at: [number, number] | undefined = c ?? (bbox ? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] : undefined);
  mapBus.setSearchPin(at && label ? { coord: at, label } : null);
  mapBus.flyTo({ bbox, center: c, zoom: 16, selectKey: key });
  toMap();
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

const featureTitle = (f: LandHit) => (f.kind === 'public' ? f.unit_name || f.owner || '' : `Parcel ${f.parcel_no}`);
const featureSub = (f: LandHit) =>
  f.kind === 'public' ? (LAND_LABELS[f.cls ?? ''] ?? 'Public land') : [f.acres ? formatAcres(f.acres) : null, f.county].filter(Boolean).join(' · ');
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
            placeholder="Place, parcel ID, spot or lat, lon"
            aria-label="Search for a place, parcel ID, spot or coordinates"
            data-test="search-input"
            @keydown.enter.prevent="onEnter"
          />
          <button v-if="q" class="clear" aria-label="Clear" @click="q = ''"><MdiIcon name="close-circle" :size="18" color="var(--ch-sub)" /></button>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div v-if="!q.trim()" class="hint muted" data-test="search-hint">
        Type a town or place, a parcel ID, one of your spots, or coordinates (latitude, longitude).
      </div>
      <button v-if="coords" class="result" @click="go(undefined, coords, undefined, formatCoord(coords[0], coords[1], 'dd'))">
        <MdiIcon name="crosshairs-gps" color="var(--ch-brand-ink)" />
        <div class="rb"><div class="rt">Go to coordinates</div><div class="muted">{{ formatCoord(coords[0], coords[1], 'dd') }}</div></div>
      </button>

      <div v-if="local.length" class="head">Downloaded land records</div>
      <button
        v-for="f in local"
        :key="f.key"
        class="result"
        @click="go([f.minx, f.miny, f.maxx, f.maxy], undefined, f.key, featureTitle(f) || 'Search result')"
      >
        <MdiIcon :name="f.kind === 'public' ? 'pine-tree' : 'home-city-outline'" color="var(--ch-brand-ink)" />
        <div class="rb"><div class="rt">{{ featureTitle(f) }}</div><div class="muted clamp">{{ featureSub(f) }}</div></div>
      </button>

      <div v-if="wps.length" class="head">Spots</div>
      <button v-for="w in wps" :key="w.id" class="result" @click="go(undefined, [w.lon, w.lat])">
        <MdiIcon name="map-marker" color="var(--ch-brand-ink)" />
        <div class="rb"><div class="rt">{{ w.name }}</div><div v-if="w.notes" class="muted clamp">{{ w.notes }}</div></div>
      </button>

      <div v-if="places.length" class="head">Places</div>
      <button v-for="(p, i) in places" :key="i" class="result" @click="go(undefined, [p.lon, p.lat], undefined, q.trim())">
        <MdiIcon name="city-variant-outline" color="var(--ch-brand-ink)" />
        <div class="rb"><div class="rt">{{ p.label.split(',')[0] }}</div><div class="muted clamp">{{ p.label }}</div></div>
      </button>
      <p v-if="places.length" class="muted osm">
        Place search by Nominatim. Data ©
        <a href="#" @click.prevent="openUrl(OSM_COPYRIGHT_URL)">OpenStreetMap contributors</a>, available under the Open Database License.
      </p>

      <div v-if="canLookUp" class="online">
        <div v-if="nothingLocal && !places.length && !busy && !err" class="muted nothing" data-test="search-nothing">
          Nothing on this phone matches. Press Enter or the button to look it up online (OpenStreetMap).
        </div>
        <div v-if="busy" class="muted">Searching…</div>
        <div v-if="err" class="err">{{ err }}</div>
        <UiButton
          :title="`Search the internet for “${q.trim()}”`"
          :kind="nothingLocal ? 'primary' : 'secondary'"
          icon="city-variant-outline"
          :disabled="busy"
          data-test="search-online"
          @click="geocode"
        />
      </div>
      <div class="page-bottom-space" />
    </ion-content>
  </ion-page>
</template>

<style scoped>
.hint {
  padding: 18px 16px;
  font-size: 15px;
  line-height: 1.4;
}
.nothing {
  text-align: center;
  font-size: 15px;
  line-height: 1.4;
}
.osm {
  font-size: 11px;
  margin: 4px 16px 8px;
}
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 12px 6px 0;
  padding: 0 12px;
  background: var(--ch-card);
  border-radius: 12px;
  border: 1px solid var(--ch-field);
}
/* the field shows it has the keyboard (the input itself draws no outline) */
.bar:focus-within {
  outline: 2px solid var(--ch-brand);
  outline-offset: -1px;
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
  line-height: 1.35; /* room for g, y, p: the cut hides anything below the line */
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
