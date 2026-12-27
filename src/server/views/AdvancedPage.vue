<script setup lang="ts">
/**
 * Settings › Advanced, in the new pages: how photos are checked and counted. Every setting is a switch or a
 * drop-down in a right-hand column (nothing to type), and saves by itself: the new value shows at once with a small
 * spinner on its row; if the server turns it down, the old value comes back with the reason. Recount is one button.
 * Detection models and Sync photos with storage are screens of their own, one tap from here.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { ADVANCED_FIELDS, createAdminClient, recountLine, type Advanced, type AdvancedField, type AdvancedKey } from '../admin';
import { origin } from '../host';
import AdvancedGroup from '../parts/AdvancedGroup.vue';
import { when } from '../status';

const POLL_MS = 4000;

const api = createAdminClient(origin());
const data = ref<Advanced | null>(null);
const loading = ref(false);
const error = ref('');
const busy = reactive(new Set<AdvancedKey>());
const recounting = ref(false);
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let open = false;

const usual = ADVANCED_FIELDS.filter((f) => !f.expert && !f.pages);
const pages = ADVANCED_FIELDS.filter((f) => f.pages);
const expert = ADVANCED_FIELDS.filter((f) => f.expert);

function watchRecount() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  if (open && data.value?.recount.pending) pollTimer = setTimeout(() => void load(true), POLL_MS);
}

/** What the server has now, without undoing a change still on its way. */
function take(d: Advanced) {
  if (data.value) for (const k of busy) d.values[k] = data.value.values[k];
  data.value = d;
}

async function load(quiet = false) {
  if (!quiet) loading.value = true;
  try {
    const d = await api.advanced();
    if (!open) return;
    take(d);
    if (!quiet) error.value = '';
  } catch (e) {
    if (!quiet) error.value = explainError(e);
  } finally {
    loading.value = false;
    watchRecount();
  }
}

async function set(f: AdvancedField, value: number | boolean) {
  const d = data.value;
  if (!d || busy.has(f.key) || d.values[f.key] === value) return;
  if (f.kind === 'pick' && !(typeof value === 'number' && Number.isFinite(value) && value >= f.min && value <= f.max)) return;
  const was = d.values[f.key];
  d.values[f.key] = value;
  busy.add(f.key);
  error.value = '';
  try {
    const now = await api.saveAdvanced(f.key, value);
    busy.delete(f.key);
    take(now);
  } catch (e) {
    busy.delete(f.key);
    if (data.value) data.value.values[f.key] = was;
    error.value = `${f.label} wasn’t saved. ${explainError(e)}`;
  }
  watchRecount();
}

async function recount() {
  if (recounting.value) return;
  recounting.value = true;
  error.value = '';
  try {
    take(await api.recount());
  } catch (e) {
    error.value = `The recount didn’t start. ${explainError(e)}`;
  } finally {
    recounting.value = false;
    watchRecount();
  }
}

onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
});

const recountText = computed(() => (data.value ? recountLine(data.value.recount, when) : ''));
const router = useIonRouter();
</script>

<template>
  <AppPage title="Advanced">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p class="lead">How photos are checked and counted. The usual settings suit most people. Changes save by themselves.</p>
    <p v-if="error" class="err" role="alert" data-test="adv-error">{{ error }}</p>
    <template v-if="data">
      <UiCols>
        <AdvancedGroup v-for="g in [{ title: 'Checking and counting', fields: usual }, { title: 'For a slow NAS or cloud storage', fields: expert }]" :key="g.title" v-bind="g" :values="data.values" :busy="busy" @set="set" />
        <template #more>
          <AdvancedGroup title="These pages" :fields="pages" :values="data.values" :busy="busy" @set="set" />
          <UiSection title="Recount">
            <div class="recount">
              <div class="rc-text">
                <div class="rc-what">Counts sightings and visits again from what’s stored.</div>
                <div class="rc-last" role="status" data-test="adv-recount-line">{{ recountText }}</div>
              </div>
              <UiButton title="Recount now" kind="secondary" icon="refresh" :loading="recounting" :disabled="data.recount.pending" data-test="adv-recount" @click="recount" />
            </div>
          </UiSection>
          <UiSection title="More">
            <UiRow label="Detection models" sub="Download or update the animal models" icon="paw" data-test="adv-models" @click="router.push('/settings/models')" />
            <UiRow label="Sync photos with storage" sub="Match the server’s list to your folders" icon="refresh" data-test="adv-sync" @click="router.push('/settings/sync')" />
          </UiSection>
        </template>
      </UiCols>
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
.recount {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
}
.rc-text {
  flex: 1;
  min-width: 0;
}
.rc-what {
  font-size: 14px;
}
.rc-last {
  font-size: 12px;
  color: var(--ch-sub);
  margin-top: 4px;
}
.recount .ui-btn {
  flex: none;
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
