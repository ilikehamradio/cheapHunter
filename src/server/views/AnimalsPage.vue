<script setup lang="ts">
/**
 * Settings › Animals, in the new pages: which animals live where the cameras are. One switch per animal, in a
 * right-hand column. Everything saves by itself: a flip shows at once with a small spinner on its row, several quick
 * flips go to the server as one save, and a save the server turns down flips back with the reason. The server then
 * relabels the stored photos by itself; one line says how that's going.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { explainError } from '../../lib/forecastServer';
import { animalsOff, createAdminClient, relabelLine, type Animals } from '../admin';
import { origin } from '../host';
import SettingRow from '../parts/SettingRow.vue';

const SAVE_AFTER_MS = 600;
const POLL_MS = 3000;

const api = createAdminClient(origin());
const data = ref<Animals | null>(null);
const loading = ref(false);
const error = ref('');
/** Rows flipped here that the server doesn't have yet. */
const unsaved = reactive(new Set<string>());
/** What the server has: the keys that are off (a failed save goes back to this). */
let saved: string[] = [];
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;
let open = false;

function watchRelabel() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  if (open && data.value?.relabeling) pollTimer = setTimeout(() => void load(true), POLL_MS);
}

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const d = await api.animals();
    if (!open) return;
    // switches flipped while this was on its way keep what the person chose
    const mine = data.value;
    if (mine && unsaved.size) {
      for (const a of d.species) if (unsaved.has(a.key)) a.on = mine.species.find((x) => x.key === a.key)?.on ?? a.on;
    } else saved = animalsOff(d.species);
    data.value = d;
    if (!quiet) error.value = '';
  } catch (e) {
    if (!quiet) error.value = explainError(e);
  } finally {
    loading.value = false;
    watchRelabel();
  }
}

function flip(key: string, on: boolean) {
  const a = data.value?.species.find((x) => x.key === key);
  if (!a || a.on === on) return;
  a.on = on;
  unsaved.add(key);
  error.value = '';
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void save(), SAVE_AFTER_MS);
}

async function save() {
  saveTimer = null;
  if (!data.value || saving) return;
  saving = true;
  const sent = animalsOff(data.value.species), keys = [...unsaved];
  try {
    await api.saveAnimalsOff(sent);
    saved = sent;
    for (const k of keys) if (data.value.species.find((a) => a.key === k)?.on === !sent.includes(k)) unsaved.delete(k);
  } catch (e) {
    // back to what the server has, with the reason
    for (const a of data.value.species) a.on = !saved.includes(a.key);
    unsaved.clear();
    error.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving = false;
  }
  if (unsaved.size) void save(); // flipped again meanwhile
  else void load(true);
}

onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  if (saveTimer) {
    clearTimeout(saveTimer);
    void save(); // leaving right after a flip still saves it
  }
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
});

const router = useIonRouter();
const modelsPage = () => router.push('/settings/models');
const relabel = computed(() => (data.value ? relabelLine(data.value) : ''));
</script>

<template>
  <AppPage title="Animals">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p class="lead">
      Turn off animals that don’t live where your cameras are. The computer then never picks them, so a raccoon at night isn’t counted as a bear. Not sure? Leave it on.
    </p>
    <p v-if="error" class="err" role="alert" data-test="animals-error">{{ error }}</p>
    <template v-if="data">
      <UiSection v-if="!data.classified" title="Needs a look">
        <UiRow label="Download the animal models" sub="Animals aren’t told apart until then. Your choices here apply once they are." icon="alert-outline" icon-color="var(--ch-accent)" data-test="animals-nomodel" @click="modelsPage" />
      </UiSection>
      <UiSection title="In your area">
        <div class="grid" data-test="animals-list">
          <SettingRow v-for="a in data.alwaysOn" :key="`always-${a.key}`" :label="a.name" sub="Always counted" :data-test="`animal-always-${a.key}`">
            <span class="fixed">Always on</span>
          </SettingRow>
          <SettingRow v-for="a in data.species" :key="a.key" :label="a.name" :sub="a.hint || undefined" :busy="unsaved.has(a.key)" tappable :data-test="`animal-${a.key}`" @tap="flip(a.key, !a.on)">
            <UiSwitch :model-value="a.on" :label="a.name" @update:model-value="(on) => flip(a.key, on)" />
          </SettingRow>
        </div>
        <p v-if="!data.species.length" class="none" data-test="animals-none">No animals to choose from yet. They show up here once the animal models are downloaded.</p>
      </UiSection>
      <p v-if="relabel" class="lead status" role="status" data-test="animals-relabel"><span v-if="data.relabeling" class="spin inline" />{{ relabel }}</p>
    </template>
  </AppPage>
</template>

<style scoped>
.lead {
  color: var(--ch-sub);
  margin: 14px 20px 0;
  font-size: 14px;
}
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.none {
  color: var(--ch-sub);
  margin: 0;
  padding: 14px;
  font-size: 14px;
}
.fixed {
  color: var(--ch-sub);
  font-size: 14px;
}
.status {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* tablets and wider: two columns, so the right half of the screen isn't empty */
@media (min-width: 720px) {
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .grid > :nth-child(odd) {
    border-right: 1px solid var(--ch-line);
  }
  .grid > :last-child:nth-child(odd) {
    grid-column: 1 / -1;
    border-right: 0;
  }
}
/* the server's wide pages: three */
@container page (min-width: 68.75em) {
  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .grid > :nth-child(n),
  .grid > :last-child:nth-child(odd) {
    grid-column: auto;
    border-right: 1px solid var(--ch-line);
  }
  .grid > :nth-child(3n) {
    border-right: 0;
  }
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
.spin.inline {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
