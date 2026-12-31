<script setup lang="ts">
/**
 * Settings › Status: what the server is doing, read-only. Each row: what it is on the left, its
 * number or state on the right. Anything with a fix opens the place to fix it. Updates: the server's own daily check
 * for a new version, on or off (off by default), what it found, and the way to the update steps.
 * Refreshes itself while open, in place (no flicker), with a small spinner in the header.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, ref, shallowRef } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { explainError, getStatus, waitingForCameraNote, type ServerStatus } from '../../lib/forecastServer';
import { setUpdateCheck, UPDATE_CHECK_LABEL, UPDATE_CHECK_SUB, updateInfo, updateLine } from '../../lib/serverUpdates';
import { cancelJob, normalizeActivity, jobHistory } from '../activity';
import { origin } from '../host';
import OwnerNotices from '../parts/OwnerNotices.vue';
import SettingRow from '../parts/SettingRow.vue';
import { sectionRoute } from '../nav';
import { statusRows, when } from '../status';

const st = shallowRef<ServerStatus | null>(null);
const loading = ref(false);
const error = ref('');
let timer: ReturnType<typeof setTimeout> | null = null;
let shown = false;

async function load() {
  if (timer) clearTimeout(timer);
  loading.value = true;
  try {
    st.value = await getStatus();
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
  } finally {
    loading.value = false;
    // every 3 seconds while the server is working on something, every 15 otherwise
    if (timer) clearTimeout(timer);
    timer = shown ? setTimeout(() => void load(), now.value?.busy ? 3000 : 15000) : null;
  }
}
onIonViewWillEnter(() => {
  shown = true;
  void load();
});
onIonViewDidLeave(() => {
  shown = false;
  if (timer) clearTimeout(timer);
  timer = null;
});

/** "Is it working?": what the server is doing right now, with each running job's progress. */
const now = computed(() => normalizeActivity(st.value?.activity));
const issuesOnly = ref(false);
const limit = ref(6);
const history = computed(() => jobHistory(st.value?.job_history));
const filtered = computed(() => history.value.filter(j => !issuesOnly.value || j.issue));
const stopping = ref('');
const stopError = ref('');
async function stop(j: { key: string; cancel: string }) {
  if (stopping.value) return;
  stopping.value = j.key;
  stopError.value = '';
  try {
    await cancelJob(origin(), j.cancel);
    await load();
  } catch (e) {
    stopError.value = `Couldn’t stop it. ${explainError(e)}`;
  } finally {
    stopping.value = '';
  }
}
const rows = computed(() => (st.value ? statusRows(st.value) : []));
const waiting = computed(() => waitingForCameraNote(st.value));
const upd = computed(() => updateInfo(st.value));
const out = computed(() => updateLine(upd.value));
/** What the daily check found, in one line ('' with the check off). */
const found = computed(() => {
  const u = upd.value;
  if (!u.enabled || out.value) return '';
  return u.latest ? `You have the newest version. Last checked ${when(u.checkedAt)}.` : 'Not checked yet: the first check runs within a few minutes.';
});
const saving = ref(false);
const updError = ref('');
/** The switch flips at once, with a small spinner; a failed save puts it back and says why. */
async function setCheck(on: boolean) {
  if (saving.value || !st.value || upd.value.enabled === null) return;
  const was = st.value;
  st.value = { ...was, update_check: on } as ServerStatus;
  saving.value = true;
  updError.value = '';
  try {
    await setUpdateCheck(on);
    await load();
  } catch (e) {
    st.value = was;
    updError.value = `Not saved. ${explainError(e)}`;
  } finally {
    saving.value = false;
  }
}
const howTo = () => router.push('/howto/update-the-server');
const notes = () => window.open(upd.value.notesUrl, '_blank', 'noopener,noreferrer');
const router = useIonRouter();
const open = (hash: string) => {
  const to = hash === '#models' ? '/settings/models' : sectionRoute(hash);
  if (to && to !== '/settings/status') router.push(to);
  else router.push('/account');
};
</script>

<template>
  <AppPage title="Status">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="status-error">{{ error }}</p>
    <OwnerNotices />
    <template v-if="st">
      <UiCols>
        <UiSection v-if="now" title="Right now">
          <p class="now" :class="{ bad: now.problem }" role="status" data-test="status-now">{{ now.line }}</p>
          <div v-for="j in now.jobs" :key="j.key" class="job" data-test="status-job">
            <div class="jobtop">
              <div class="jobname">{{ j.label }}<small v-if="j.sub">{{ j.sub }}</small></div>
              <b>{{ j.value }}</b>
            </div>
            <progress v-if="j.percent !== null" max="100" :value="j.percent" :aria-label="j.label" />
            <progress v-else :aria-label="j.label" />
            <UiButton v-if="j.cancel" class="stop" title="Cancel" kind="secondary" :loading="stopping === j.key" data-test="status-job-cancel" @click="stop(j)" />
          </div>
          <p v-if="stopError" class="now bad" role="alert">{{ stopError }}</p>
          <div v-if="now.models" class="job"><UiButton title="Get the animal models" data-test="status-get-models" @click="open('#models')" /></div>
        </UiSection>
        <UiSection title="Photos">
          <template v-for="r in rows" :key="r.key">
            <UiRow v-if="r.fix" :label="r.label" :sub="r.sub" :value="r.value" :icon="r.icon" :icon-color="r.warn ? 'var(--ch-accent)' : undefined" :data-test="`status-${r.key}`" @click="open(r.fix)" />
            <UiRow v-else :label="r.label" :sub="r.sub" :value="r.value" :icon="r.icon" :icon-color="r.warn ? 'var(--ch-accent)' : undefined" :data-test="`status-${r.key}`" />
          </template>
          <UiRow v-if="waiting" label="Waiting for a camera" :sub="waiting" icon="alert-outline" icon-color="var(--ch-accent)" data-test="status-waiting" @click="open('#settings/photos')" />
        </UiSection>
        <template #more>
          <UiSection v-if="Array.isArray(st.job_history)" title="Job history">
            <div class="history" data-test="job-history">
              <p>Latest 100 jobs · times on this device</p>
              <label v-if="history.length"><input v-model="issuesOnly" type="checkbox" @change="limit = 6" /> Only problems and cancellations</label>
              <p v-if="!filtered.length">{{ issuesOnly ? 'No problems in recent jobs.' : 'Finished jobs will appear here.' }}</p>
              <ol>
                <li v-for="(j, i) in filtered.slice(0, limit)" :key="i">
                  <div class="jobtop">
                    <strong class="jobname">{{ j.label }}</strong>
                    <span :class="{ issue: j.issue }">{{ j.outcome }}</span>
                  </div>
                  <div v-if="j.detail">{{ j.detail }}</div>
                  <small><time :datetime="j.iso">{{ j.finished }}</time> · {{ j.duration }}</small>
                </li>
              </ol>
              <UiButton v-if="filtered.length > limit" kind="secondary" title="Show older jobs" @click="limit += 10" />
              <UiButton v-else-if="limit > 6" kind="secondary" title="Show fewer jobs" @click="limit = 6" />
            </div>
          </UiSection>
          <UiSection title="This server">
            <UiRow label="Version" :value="st.version ?? '?'" icon="server-network" data-test="status-version" />
          </UiSection>
          <UiSection title="Updates">
            <SettingRow v-if="upd.enabled !== null" :label="UPDATE_CHECK_LABEL" :sub="`${UPDATE_CHECK_SUB} Off by default.`" :busy="saving" tappable data-test="status-update-check" @tap="setCheck(!upd.enabled)">
              <UiSwitch :model-value="upd.enabled === true" :label="UPDATE_CHECK_LABEL" @update:model-value="setCheck" />
            </SettingRow>
            <div class="upd">
              <p v-if="updError" class="bad" role="alert" data-test="status-update-error">{{ updError }}</p>
              <p v-if="out" class="out" data-test="status-update-out"><b>{{ out }}.</b></p>
              <p v-else-if="found" class="quiet" data-test="status-update-none">{{ found }}</p>
              <div class="btns">
                <UiButton title="How to update" :kind="out ? 'primary' : 'secondary'" data-test="status-update-howto" @click="howTo" />
                <UiButton v-if="out" title="Release notes" kind="secondary" icon="open-in-new" data-test="status-update-notes" @click="notes" />
              </div>
            </div>
          </UiSection>
        </template>
      </UiCols>
    </template>
  </AppPage>
</template>

<style scoped>
.now {
  margin: 0;
  padding: 12px 14px;
  font-size: 15px;
}
.job {
  padding: 0 14px 12px;
}
.jobtop {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 14px;
}
.jobname {
  flex: 1;
  min-width: 0;
}
.history {
  padding: 0 14px 12px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.history ol { margin: 0; padding: 0; list-style: none; }
.history li { padding: 12px 0; border-top: 1px solid var(--ch-line); line-height: 1.55; }
.history label { display: flex; align-items: center; min-height: 44px; gap: 8px; }
.history input { width: 20px; height: 20px; accent-color: var(--ch-brand); }
.history small, .history p { color: var(--ch-sub); }
.history .issue { color: var(--ch-danger); font-weight: bold; }
.jobname small {
  display: block;
  color: var(--ch-sub);
}
progress {
  width: 100%;
  margin-top: 8px;
  accent-color: var(--ch-brand);
}
.stop {
  margin-top: 10px;
}
.now.bad {
  color: var(--ch-danger);
}
.upd {
  padding: 12px 14px;
}
.upd p {
  margin: 0 0 12px;
  font-size: 14px;
}
.upd .quiet {
  color: var(--ch-sub);
}
.upd .bad {
  color: var(--ch-danger);
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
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
