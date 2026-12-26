<script setup lang="ts">
/**
 * Settings › Status, in the new pages: what the server is doing, read-only. Each row: what it is on the left, its
 * number or state on the right. Anything with a fix opens the place to fix it (the server's usual pages for now).
 * Refreshes itself while open, in place (no flicker), with a small spinner in the header.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, ref, shallowRef } from 'vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError, getStatus, waitingForCameraNote, type ServerStatus } from '../../lib/forecastServer';
import { updateInfo, visibleUpdateLine } from '../../lib/serverUpdates';
import { sectionRoute } from '../nav';
import { statusRows } from '../status';

const st = shallowRef<ServerStatus | null>(null);
const loading = ref(false);
const error = ref('');
let timer: ReturnType<typeof setInterval> | null = null;

async function load() {
  loading.value = true;
  try {
    st.value = await getStatus();
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
  } finally {
    loading.value = false;
  }
}
onIonViewWillEnter(() => {
  void load();
  timer = setInterval(() => void load(), 15000);
});
onIonViewDidLeave(() => {
  if (timer) clearInterval(timer);
  timer = null;
});

const rows = computed(() => (st.value ? statusRows(st.value) : []));
const waiting = computed(() => waitingForCameraNote(st.value));
const update = computed(() => (st.value ? visibleUpdateLine(updateInfo(st.value), null) : null));
const router = useIonRouter();
const open = (hash: string) => {
  const to = sectionRoute(hash);
  if (to && to !== '/settings/status') router.push(to);
  else location.assign(`/${hash}`);
};
</script>

<template>
  <AppPage title="Status">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <p v-if="error" class="err" role="alert" data-test="status-error">{{ error }}</p>
    <template v-if="st">
      <UiSection title="Photos">
        <template v-for="r in rows" :key="r.key">
          <UiRow v-if="r.fix" :label="r.label" :sub="r.sub" :value="r.value" :icon="r.icon" :icon-color="r.warn ? 'var(--ch-accent)' : undefined" :data-test="`status-${r.key}`" @click="open(r.fix)" />
          <UiRow v-else :label="r.label" :sub="r.sub" :value="r.value" :icon="r.icon" :icon-color="r.warn ? 'var(--ch-accent)' : undefined" :data-test="`status-${r.key}`" />
        </template>
        <UiRow v-if="waiting" label="Waiting for a camera" :sub="waiting" icon="alert-outline" icon-color="var(--ch-accent)" data-test="status-waiting" @click="open('#settings/photos')" />
      </UiSection>
      <UiSection title="This server">
        <UiRow label="Version" :value="st.version ?? '?'" icon="server-network" :sub="update ?? undefined" data-test="status-version" @click="open('#settings/status')" />
      </UiSection>
    </template>
  </AppPage>
</template>

<style scoped>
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
