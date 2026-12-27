<script setup lang="ts">
/**
 * Settings › Backup & restore, in the new pages. Make a backup: one file with everything but the photos and models,
 * protected with a password if wanted, saved by the browser. Restore: choose a backup file, confirm that it replaces
 * everything, and the server checks it completely before anything changes, then restarts by itself.
 * Bringing in results from another server is a screen of its own, one tap from here.
 */
import { useIonRouter } from '@ionic/vue';
import { ref, shallowRef } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { createAccessClient, fileProblem, passwordProblem } from '../access';
import { origin } from '../host';
import SettingRow from '../parts/SettingRow.vue';

const api = createAccessClient(origin());

// ---- make a backup
const protect = ref(true);
const pass = ref('');
const pass2 = ref('');
const making = ref(false);
const makeProblem = ref('');
const makeNote = ref('');

async function make() {
  if (making.value) return;
  makeNote.value = '';
  makeProblem.value = passwordProblem(protect.value, pass.value, pass2.value);
  if (makeProblem.value) return;
  making.value = true;
  try {
    const { blob, name } = await api.backup(protect.value ? pass.value : '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    pass.value = pass2.value = '';
    makeNote.value = `Saved as ${name}. Keep it somewhere safe${protect.value ? ', and remember its password: it can’t be recovered' : ''}.`;
  } catch (e) {
    makeProblem.value = `Couldn’t make the backup. ${e instanceof HttpError && e.detail ? e.detail : explainError(e)}`;
  } finally {
    making.value = false;
  }
}

// ---- restore
const file = shallowRef<File | null>(null);
const rpass = ref('');
const sure = ref(false);
const restoring = ref(false);
const restoreProblem = ref('');
const restored = ref('');

function picked(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0] ?? null;
  restoreProblem.value = '';
  sure.value = false;
}
function ask() {
  restoreProblem.value = fileProblem(file.value);
  if (!restoreProblem.value) sure.value = true;
}
async function restore() {
  if (restoring.value || !file.value) return;
  restoring.value = true;
  restoreProblem.value = '';
  try {
    const r = await api.restore(file.value, rpass.value);
    rpass.value = '';
    sure.value = false;
    restored.value = r.restarting
      ? 'The backup checks out. The server is restarting with it: wait a minute, then reload this page and sign in with the access key of the server the backup came from.'
      : 'The backup checks out. Restart the server to finish, then sign in with the access key of the server the backup came from.';
  } catch (e) {
    sure.value = false;
    restoreProblem.value = e instanceof Error ? e.message : explainError(e);
  } finally {
    restoring.value = false;
  }
}
const router = useIonRouter();
</script>

<template>
  <AppPage title="Backup & restore">
    <UiCols>
      <UiSection title="Make a backup">
        <p class="say">One file with everything on this server except your photos and the animal models: settings, cameras, visits, what you taught it.</p>
        <SettingRow label="Protect with a password" :sub="protect ? 'It holds your access key and storage sign-ins, locked with your password.' : 'Without one, anyone who gets this file can sign in to your server and your photo storage.'" tappable data-test="backup-protect" @tap="protect = !protect">
          <UiSwitch :model-value="protect" label="Protect with a password" @update:model-value="(on) => (protect = on)" />
        </SettingRow>
        <form class="block" data-test="backup-form" @submit.prevent="make">
          <div v-if="protect" class="two">
            <input v-model="pass" class="ch-input" type="password" autocomplete="new-password" aria-label="Password for the backup" placeholder="Password (8 or more)" data-test="backup-pass" />
            <input v-model="pass2" class="ch-input" type="password" autocomplete="new-password" aria-label="The password again" placeholder="Again" data-test="backup-pass2" />
          </div>
          <p v-if="makeProblem" class="err" role="alert" data-test="backup-problem">{{ makeProblem }}</p>
          <div class="btns">
            <UiButton title="Make a backup" icon="download" :loading="making" data-test="backup-make" />
            <span v-if="making" class="hint tight" role="status">This can take a minute.</span>
          </div>
          <p v-if="makeNote" class="ok" role="status" data-test="backup-note">{{ makeNote }}</p>
        </form>
      </UiSection>
      <template #more>
        <UiSection title="Restore a backup">
          <div class="block">
            <p class="say flush">Moving to a new server, or putting things back after a problem? Choose a backup file. Your photos aren’t touched.</p>
            <template v-if="!restored">
              <input class="file" type="file" aria-label="Backup file" data-test="restore-file" :disabled="restoring" @change="picked" />
              <input v-model="rpass" class="ch-input gap" type="password" autocomplete="off" aria-label="Backup password" placeholder="Backup password (if it has one)" data-test="restore-pass" />
              <p v-if="restoreProblem" class="err" role="alert" data-test="restore-problem">{{ restoreProblem }}</p>
              <div v-if="sure" class="ask" data-test="restore-ask">
                <p><b>This replaces everything on this server</b> with what’s in the backup: settings, cameras, visits and the access key. It is checked completely first; if anything is wrong, nothing changes.</p>
                <div class="btns">
                  <UiButton title="Replace everything" kind="danger" :loading="restoring" data-test="restore-yes" @click="restore" />
                  <UiButton title="Cancel" kind="ghost" :disabled="restoring" data-test="restore-no" @click="sure = false" />
                </div>
              </div>
              <div v-else class="btns">
                <UiButton title="Restore" kind="secondary" icon="upload" data-test="restore-go" @click="ask" />
              </div>
            </template>
            <p v-else class="ok" role="status" data-test="restore-done">{{ restored }}</p>
          </div>
        </UiSection>

        <UiSection title="More">
          <UiRow label="Bring in results from another server" sub="So this server doesn’t check the same photos again" icon="cloud-sync-outline" data-test="backup-merge" @click="router.push('/settings/merge')" />
        </UiSection>
      </template>
    </UiCols>
  </AppPage>
</template>

<style scoped>
.say {
  margin: 0;
  padding: 12px 14px;
  font-size: 14px;
  border-bottom: 1px solid var(--ch-line);
}
.say.flush {
  padding: 0 0 12px;
  border: 0;
}
.block {
  padding: 12px 14px;
}
.two {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}
.two .ch-input {
  min-width: 0;
}
.file {
  display: block;
  width: 100%;
  font: inherit;
  font-size: 14px;
  color: var(--ch-ink);
}
.gap {
  margin: 12px 0;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.err {
  color: var(--ch-danger);
  margin: 0 0 12px;
  font-size: 14px;
}
.ok {
  margin: 12px 0 0;
  font-size: 14px;
}
.hint.tight {
  font-size: 12px;
  color: var(--ch-sub);
}
.ask {
  padding: 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  font-size: 14px;
}
.ask p {
  margin: 0 0 12px;
}
</style>
