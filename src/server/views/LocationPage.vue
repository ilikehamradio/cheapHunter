<script setup lang="ts">
/**
 * Settings › Location & time: where the cameras are (pasted "lat, lon" or this device's own
 * location), the time zone, how new cameras' clocks run, the weather forecast, and two optional season dates picked
 * from lists. One Save for the whole screen; only what changed is sent.
 */
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { useUnsaved } from '../../composables/unsaved';
import { explainError } from '../../lib/forecastServer';
import { CAMERA_CLOCKS, createLocationClient, locationPatch, zoneGroups, type LocationSettings } from '../admin';
import { origin } from '../host';
import MonthDay from '../parts/MonthDay.vue';
import SettingRow from '../parts/SettingRow.vue';
import { parseSpot, SPOT_HINT, spotText } from '../places';

const api = createLocationClient(origin());
const was = ref<LocationSettings | null>(null);
const zones = ref<string[]>([]);
/** No location saved here, but the cameras have theirs: the server uses those meanwhile. */
const fromCameras = ref(false);
const f = reactive({ spot: '', tz: '', cameraClock: 'local', weather: null as boolean | null, seasonOpener: '', rutPeak: '' });
const loading = ref(false);
const saving = ref(false);
const locating = ref(false);
const error = ref('');
const problem = ref('');
const note = ref('');
let open = false;

function fill(s: LocationSettings) {
  was.value = s;
  Object.assign(f, { spot: spotText(s.spot), tz: s.tz, cameraClock: s.cameraClock, weather: s.weather, seasonOpener: s.seasonOpener, rutPeak: s.rutPeak });
}
useUnsaved(
  () => {
    const s = was.value;
    return !!s && (f.spot !== spotText(s.spot) || f.tz !== s.tz || f.cameraClock !== s.cameraClock || f.weather !== s.weather || f.seasonOpener !== s.seasonOpener || f.rutPeak !== s.rutPeak);
  },
  () => was.value && fill(was.value),
);
async function load() {
  loading.value = true;
  try {
    const r = await api.load();
    if (!open) return;
    zones.value = r.zones;
    fromCameras.value = r.used === 'cameras';
    fill(r.settings);
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
  } finally {
    loading.value = false;
  }
}
onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
});

const groups = computed(() => zoneGroups(zones.value));
const canLocate = typeof window !== 'undefined' && window.isSecureContext && !!navigator.geolocation;
function useMyLocation() {
  if (locating.value || !navigator.geolocation) return;
  locating.value = true;
  problem.value = '';
  navigator.geolocation.getCurrentPosition(
    (g) => {
      locating.value = false;
      f.spot = `${Math.round(g.coords.latitude * 100) / 100}, ${Math.round(g.coords.longitude * 100) / 100}`;
    },
    (e) => {
      locating.value = false;
      problem.value = e.code === 1 ? 'Location access was turned down. Paste the numbers instead, or allow location for this page.' : 'Couldn’t get your location. Paste the numbers instead.';
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
  );
}

async function save() {
  if (saving.value || !was.value) return;
  note.value = '';
  const s = parseSpot(f.spot);
  if ('problem' in s) return void (problem.value = s.problem);
  if ('empty' in s && was.value.spot) return void (problem.value = 'The location can’t be taken away: the weather and sun times need it. Put the numbers back, or paste new ones.');
  if (!f.tz) return void (problem.value = 'Choose a time zone.');
  problem.value = '';
  const body = locationPatch(was.value, { spot: 'spot' in s ? s.spot : null, tz: f.tz, cameraClock: f.cameraClock, weather: f.weather, seasonOpener: f.seasonOpener, rutPeak: f.rutPeak });
  if (!Object.keys(body).length) return void (note.value = 'Nothing to save: it’s all as it was.');
  saving.value = true;
  try {
    fill(await api.save(body));
    note.value = 'Saved. The forecast updates shortly.';
  } catch (e) {
    problem.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage title="Location & time">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="loc-error">{{ error }}</p>
    <form v-if="was" data-test="loc-form" @submit.prevent="save">
      <UiCols>
        <UiSection title="Where your cameras are">
          <div class="block">
            <p v-if="!was.spot && fromCameras" class="hint uses" data-test="loc-uses">No location saved here, so the server uses its cameras’ location. Add one if that’s not right.</p>
            <div v-else-if="!was.spot" class="need" data-test="loc-missing">No location saved yet. The weather and sun times need one.</div>
            <div class="line">
              <input v-model="f.spot" class="ch-input" aria-label="Latitude, longitude" placeholder="33.30, -108.45" data-test="loc-spot" />
              <UiButton v-if="canLocate" title="Use mine" kind="secondary" icon="crosshairs-gps" :loading="locating" type="button" data-test="loc-locate" @click="useMyLocation" />
            </div>
            <p class="hint">{{ SPOT_HINT }} Each property can have its own under Cameras &amp; properties.</p>
          </div>
          <SettingRow label="Time zone" sub="Where the cameras are">
            <select v-model="f.tz" aria-label="Time zone" data-test="loc-tz">
              <option v-if="!f.tz" value="" disabled>Choose…</option>
              <optgroup v-for="g in groups" :key="g.label" :label="g.label">
                <option v-for="z in g.zones" :key="z.value" :value="z.value">{{ z.label }}</option>
              </optgroup>
            </select>
          </SettingRow>
          <SettingRow label="Clock for new cameras" sub="Each camera can be changed later">
            <select v-model="f.cameraClock" aria-label="Clock for new cameras" data-test="loc-clock">
              <option v-for="c in CAMERA_CLOCKS" :key="c.value" :value="c.value">{{ c.label }}</option>
            </select>
          </SettingRow>
        </UiSection>
        <template #more>
          <UiSection title="Weather">
            <SettingRow label="Use the weather forecast" sub="Makes the forecast much better. Sends only a rough location (about 10 km) to Open-Meteo." :tappable="f.weather !== null" data-test="loc-weather" @tap="f.weather = !f.weather">
              <UiSwitch v-if="f.weather !== null" :model-value="f.weather" label="Use the weather forecast" @update:model-value="(on) => (f.weather = on)" />
              <span v-else class="dim">Not known</span>
            </SettingRow>
          </UiSection>
          <UiSection title="Season dates (optional)">
            <SettingRow label="Deer season opens" sub="Leave it Not set if you’re not sure" data-test="loc-opener">
              <MonthDay v-model="f.seasonOpener" label="Deer season opens" />
            </SettingRow>
            <SettingRow label="Peak of the rut" sub="Only for a property with no rut date of its own" data-test="loc-rut">
              <MonthDay v-model="f.rutPeak" label="Peak of the rut" />
            </SettingRow>
          </UiSection>
          <p class="hint out">The forecast uses these dates only if its check against your photos finds they help. They are not legal dates: check your state’s regulations.</p>
        </template>
      </UiCols>
      <p v-if="problem" class="err" role="alert" data-test="loc-problem">{{ problem }}</p>
      <div class="save">
        <UiButton title="Save" :loading="saving" data-test="loc-save" />
        <span v-if="note" class="note" role="status" data-test="loc-note">{{ note }}</span>
      </div>
    </form>
  </AppPage>
</template>

<style scoped>
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.block {
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
}
.need {
  color: var(--ch-accent);
  font-weight: 600;
  font-size: 14px;
  margin-bottom: 10px;
}
.block .uses {
  margin: 0 0 10px;
}
.line {
  display: flex;
  gap: 10px;
  align-items: center;
}
.line .ch-input {
  flex: 1;
  min-width: 0;
}
.line .ui-btn {
  flex: none;
}
.hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
.hint.out {
  margin: 10px 20px 0;
}
.dim {
  color: var(--ch-sub);
  font-size: 14px;
}
.save {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 16px 16px 0;
}
.note {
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
