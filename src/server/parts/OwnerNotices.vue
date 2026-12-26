<script setup lang="ts">
/**
 * Two notices for the owner, shown until closed: photos whose label the server couldn't be sure belongs to them after
 * they were read again ("Look at them", then Done), and photos with a date no camera has (OK). Each is a card: the
 * words, then its buttons on a line of their own.
 */
import { onMounted, ref } from 'vue';
import PhotoViewer, { type ViewerItem } from '../../components/PhotoViewer.vue';
import UiButton from '../../components/ui/UiButton.vue';
import { explainError } from '../../lib/forecastServer';
import { createCamToolsClient, type Notices } from '../camtools';
import { origin } from '../host';

const api = createCamToolsClient(origin());
const n = ref<Notices>({ fixes: null, odd: '' });
const busy = ref('');
const problem = ref('');
const viewer = ref<ViewerItem[] | null>(null);

async function load() {
  try {
    n.value = (await api.status()).notices;
  } catch {
    // no notices is the quiet state: the screen under it says when the server can't be reached
  }
}
onMounted(load);
defineExpose({ load });

async function run(key: string, fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = key;
  problem.value = '';
  try {
    await fn();
  } catch (e) {
    problem.value = explainError(e);
  } finally {
    busy.value = '';
  }
}
const look = () => (viewer.value = (n.value.fixes?.photos ?? []).map((p) => ({ id: p.id, key: `fix-${p.id}`, caption: p.path })));
const done = () =>
  run('fixes', async () => {
    const left = await api.fixesSeen((n.value.fixes?.photos ?? []).map((p) => p.id));
    n.value = { ...n.value, fixes: left };
  });
const ok = () =>
  run('odd', async () => {
    await api.oddSeen();
    n.value = { ...n.value, odd: '' };
  });
</script>

<template>
  <div v-if="n.fixes" class="notice" role="status" data-test="notice-fixes">
    <p>{{ n.fixes.note }}</p>
    <div class="btns">
      <UiButton :title="n.fixes.photos.length === 1 ? 'Look at it' : 'Look at them'" kind="secondary" data-test="notice-fixes-look" @click="look" />
      <UiButton title="Done" :loading="busy === 'fixes'" data-test="notice-fixes-done" @click="done" />
    </div>
  </div>
  <div v-if="n.odd" class="notice" role="status" data-test="notice-odd">
    <p>{{ n.odd }}</p>
    <div class="btns"><UiButton title="OK" :loading="busy === 'odd'" data-test="notice-odd-ok" @click="ok" /></div>
  </div>
  <p v-if="problem" class="bad" role="alert" data-test="notice-problem">{{ problem }}</p>
  <PhotoViewer v-if="viewer" :items="viewer" :start="0" :guest="false" @close="viewer = null" />
</template>

<style scoped>
.notice {
  margin: 14px 16px 0;
  padding: 12px 14px;
  border: 1px solid var(--ch-accent);
  border-radius: 12px;
  background: var(--ch-card);
  font-size: 14px;
}
.notice p {
  margin: 0;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 10px;
}
.bad {
  margin: 10px 20px 0;
  color: var(--ch-danger);
  font-size: 14px;
}
</style>
