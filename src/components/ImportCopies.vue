<script setup lang="ts">
/**
 * Photo copies on the forecast server (an SD card, the SFTP inbox, an upload): the one running now, live, with its
 * question (which camera is this card from?) and Stop, then the recent ones. The screen it's on runs the watcher
 * (composables/importWatch.ts) and passes its state. Admin access key only. Text and numbers, never photos.
 */
import { computed, ref, watch } from 'vue';
import { confirmDialog, showAlert, toast } from '../composables/dialogs';
import { explainError } from '../lib/forecastServer';
import {
  cancelImport, canCancel, filesText, fmtBytes, needsCamera, pickCardCamera, recentFilesText, percent, progress, speedText, stateText, type Import, type WatchState,
} from '../lib/serverStorage';
import { cameraLabels, cameraProblem, existingCamera, getUploadInfo, type UploadInfo } from '../lib/serverUpload';
import UiButton from './ui/UiButton.vue';
import UiRow from './ui/UiRow.vue';
import UiSection from './ui/UiSection.vue';

const props = defineProps<{ state: WatchState; /** What to say when nothing runs. */ idle?: string }>();
const asked = computed(() => props.state.phase !== 'loading' || !!props.state.storage);
const active = computed(() => props.state.active);
const activeShare = computed(() => (active.value ? progress(active.value) : null));
const canceling = ref(false);

function source(i: Import): string {
  if (i.source === 'sftp') return 'SFTP inbox';
  if (i.source === 'upload') return ['Uploaded photos', i.camera].filter(Boolean).join(' · ');
  return [i.card_label ? `Card ${i.card_label}` : 'SD card', i.camera].filter(Boolean).join(' · ');
}
function when(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function recentSub(i: Import): string {
  return [source(i), when(i.finished_at ?? i.started_at), recentFilesText(i)].filter(Boolean).join(' · ');
}

// ---- a card seen for the first time: which camera is it from? Asked once, then that card is copied by itself.
const NEW = '\u0000new';
const asking = computed(() => (active.value && needsCamera(active.value) ? active.value.id : null));
const cams = ref<UploadInfo['cameras']>([]);
const labels = computed(() => cameraLabels(cams.value));
const camera = ref('');
const newCamera = ref('');
const cameraError = ref('');
const picking = ref(false);
watch(
  asking,
  async (id) => {
    camera.value = newCamera.value = cameraError.value = '';
    if (!id) return;
    try {
      cams.value = (await getUploadInfo()).cameras;
    } catch {
      cams.value = []; // the name can still be typed
    }
    if (!cams.value.length) camera.value = NEW;
  },
  { immediate: true },
);
async function startCopy() {
  const id = asking.value;
  if (!id || picking.value) return;
  const typed = newCamera.value.replace(/\s+/g, ' ').trim();
  if (!camera.value) return void (cameraError.value = 'Pick the camera this card is from.');
  const known = camera.value === NEW ? existingCamera(typed, cams.value)?.camera : camera.value;
  const wrong = known ? null : cameraProblem(typed);
  if (wrong) return void (cameraError.value = wrong);
  cameraError.value = '';
  picking.value = true;
  try {
    await pickCardCamera(id, known ?? typed);
    // the stream says so too, a moment later: the question goes at once
    if (active.value?.id === id) active.value.camera = known ?? typed;
    await toast('Copying the card');
  } catch (e) {
    cameraError.value = explainError(e);
  } finally {
    picking.value = false;
  }
}

async function cancel() {
  const i = active.value;
  if (!i || canceling.value) return;
  const ok = await confirmDialog(
    'Stop copying?',
    'Photos already copied stay on the drive. The rest stay on the card (or in the inbox), so you can copy them later.',
    'Stop copying',
    true,
  );
  if (!ok) return;
  canceling.value = true;
  try {
    await cancelImport(i.id);
    await toast('Stopping…');
  } catch (e) {
    await showAlert("Couldn't stop it", explainError(e));
  } finally {
    canceling.value = false;
  }
}
</script>

<template>
  <UiSection title="Copying now">
    <template #right>
      <span v-if="state.phase === 'live'" class="live" data-test="live"><span class="dot" /> Live</span>
      <span v-else-if="state.phase === 'polling'" class="live muted">Updates every few seconds</span>
    </template>
    <div v-if="active" class="pad transfer" data-test="active">
      <div class="state">{{ stateText(active) }}</div>
      <div class="muted small">{{ source(active) }}</div>
      <form v-if="asking" class="ask" data-test="card-camera" @submit.prevent="startCopy">
        <select v-model="camera" class="field" aria-label="Camera" data-test="card-camera-pick" :disabled="picking">
          <option value="" disabled>Pick a camera…</option>
          <option v-for="c in cams" :key="c.camera" :value="c.camera">{{ labels.get(c.camera) ?? c.name }}</option>
          <option :value="NEW">A new camera…</option>
        </select>
        <input v-if="camera === NEW" v-model="newCamera" class="ch-input" maxlength="64" autocomplete="off" aria-label="New camera's name" placeholder="North feeder" data-test="card-camera-new" :disabled="picking" />
        <p v-if="cameraError" class="askerr small" role="alert" data-test="card-camera-error">{{ cameraError }}</p>
        <UiButton title="Copy the card" icon="check" :loading="picking" data-test="card-camera-go" @click="startCopy" />
        <p class="muted small">Asked once: next time, this card is copied by itself.</p>
      </form>
      <template v-else>
      <div class="bar" role="progressbar" :aria-valuenow="activeShare === null ? undefined : Math.floor(activeShare * 100)" aria-valuemin="0" aria-valuemax="100">
        <div class="fill" :class="{ unknown: activeShare === null }" :style="{ width: activeShare === null ? '30%' : `${activeShare * 100}%` }" />
      </div>
      <div class="numbers">
        <span>{{ filesText(active) }}</span>
        <span v-if="percent(active)">{{ percent(active) }}</span>
      </div>
      <div v-if="active.bytes_total" class="muted small">{{ fmtBytes(active.bytes_done) }} of {{ fmtBytes(active.bytes_total) }}</div>
      <div v-if="speedText(active)" class="muted small" data-test="speed">{{ speedText(active) }}</div>
      <p v-if="active.source === 'sd'" class="muted small">Leave the card in until it says it's safe to remove.</p>
      </template>
      <UiButton v-if="canCancel(active)" title="Stop copying" kind="secondary" icon="cancel" :loading="canceling" @click="cancel" />
    </div>
    <div v-else-if="state.phase === 'offline'" class="pad muted small" data-test="idle-unknown">
      Can't check copies until the server is back.
    </div>
    <div v-else-if="asked" class="pad muted small" data-test="idle">
      {{ idle ?? "Nothing copying right now. Plug a camera's SD card into the server, or send photos to its SFTP inbox." }}
    </div>
  </UiSection>

  <UiSection v-if="state.recent.length" title="Recent copies">
    <UiRow
      v-for="i in state.recent"
      :key="i.id"
      :icon="i.state === 'failed' ? 'alert-outline' : i.state === 'done' ? 'check' : 'cancel'"
      :icon-color="i.state === 'failed' ? 'var(--ch-danger)' : undefined"
      :label="stateText(i)"
      :sub="recentSub(i)"
    />
  </UiSection>
</template>

<style scoped>
.live {
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ch-brand-ink);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}
.transfer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ask {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.field {
  width: 100%;
  min-height: 48px;
  padding: 0 10px;
  border: 1px solid var(--ch-field, var(--ch-sub));
  border-radius: 10px;
  background: var(--ch-card);
  color: var(--ch-ink);
  font: inherit;
  font-size: 16px;
}
.askerr {
  color: var(--ch-danger-ink);
}
.state {
  font-weight: 600;
  font-size: 16px;
}
.small {
  font-size: 13px;
  margin: 0;
}
.bar {
  height: 10px;
  border-radius: 5px;
  background: var(--ch-line);
  overflow: hidden;
}
.fill {
  height: 100%;
  background: var(--ch-brand);
  border-radius: 5px;
  transition: width 0.4s ease;
}
.fill.unknown {
  opacity: 0.5;
}
.numbers {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  margin-top: 6px;
}
</style>
